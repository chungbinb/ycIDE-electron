package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/go-sql-driver/mysql"
)

const (
	flash        = "deepseek-flash"
	pro          = "deepseek-v4-pro"
	publicOrigin = "https://api.ycide.dev"
	forumOrigin  = "https://bbs.ycide.dev"
	gatewayAddr  = "127.0.0.1:18761"
)

type problem struct {
	Status        int
	Code, Message string
}

func (p *problem) Error() string                  { return p.Code }
func fail(status int, code, message string) error { return &problem{status, code, message} }
func invalid() error {
	return fail(400, "invalid_request", "请求参数无效，请检查后重试。")
}
func unauthorized() error {
	return fail(401, "unauthorized", "授权已过期，请重新从 ycIDE 社区进入。")
}
func validID(id string) bool {
	if len(id) != 32 || id != strings.ToLower(id) {
		return false
	}
	_, err := hex.DecodeString(id)
	return err == nil
}
func newID() string {
	var data [16]byte
	rand.Read(data[:])
	return hex.EncodeToString(data[:])
}
func ticketShape(ticket string) bool {
	if len(ticket) != 43 {
		return false
	}
	for _, c := range ticket {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}
func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func respondError(w http.ResponseWriter, err error) {
	var p *problem
	if !errors.As(err, &p) {
		logFault("request", err)
		p = &problem{503, "temporarily_unavailable", "服务暂时不可用，请稍后重试。"}
	}
	reply(w, p.Status, map[string]any{"error": map[string]string{"message": p.Message, "code": p.Code}})
}

// 不记录请求内容、凭证或供应商原始错误。日志仅保留类别和数据库错误编号。
func logFault(stage string, err error) {
	var m *mysql.MySQLError
	if errors.As(err, &m) {
		log.Printf("%s mysql=%d", stage, m.Number)
		return
	}
	log.Printf("%s type=%T", stage, err)
}
func decode(w http.ResponseWriter, r *http.Request, limit int64, v any) error {
	mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mt != "application/json" {
		return invalid()
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		return fail(413, "too_large", "请求过大，请缩短上下文或减少附件。")
	}
	if json.Unmarshal(body, v) != nil {
		return invalid()
	}
	return nil
}

type Identity struct {
	UID      int64  `json:"uid"`
	Username string `json:"username"`
	Admin    bool   `json:"admin"`
}
type Service struct {
	store                 Store
	key                   string
	admins                map[int64]bool
	forumURL, deepseekURL string
	forum, provider       *http.Client
	console               sessions
	slots                 chan struct{}
	authSlots             chan struct{}
}

func transport(localForum bool) *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.Proxy = nil
	t.MaxIdleConnsPerHost = 16
	t.ResponseHeaderTimeout = 75 * time.Second
	t.MaxResponseHeaderBytes = 65536
	if localForum {
		// 本机 Nginx，保持 HTTPS 证书及 SNI 校验。
		d := net.Dialer{Timeout: 5 * time.Second}
		t.DialContext = func(ctx context.Context, _ string, addr string) (net.Conn, error) {
			if addr != "bbs.ycide.dev:443" {
				return nil, errors.New("unexpected origin")
			}
			return d.DialContext(ctx, "tcp", "127.0.0.1:443")
		}
	}
	return t
}
func refuseRedirect(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
func newService(s Store, key string, admins map[int64]bool, local bool) *Service {
	return &Service{
		store: s, key: key, admins: admins, slots: make(chan struct{}, 24), authSlots: make(chan struct{}, 24),
		forumURL:    forumOrigin + "/plugin.php?id=ycideai:api",
		deepseekURL: "https://api.deepseek.com/chat/completions",
		forum:       &http.Client{Timeout: 10 * time.Second, CheckRedirect: refuseRedirect, Transport: transport(local)},
		provider:    &http.Client{Timeout: 4 * time.Minute, CheckRedirect: refuseRedirect, Transport: transport(false)},
	}
}

// 桌面令牌只发给 Discuz。网关用一次性票据向固定的论坛接口换取身份，忽略客户端传入的 UID。
func (g *Service) redeem(ctx context.Context, ticket, scope string) (Identity, error) {
	var ident Identity
	if !ticketShape(ticket) {
		return ident, unauthorized()
	}
	select {
	case g.authSlots <- struct{}{}:
		defer func() { <-g.authSlots }()
	default:
		return ident, fail(503, "busy", "社区认证繁忙，请稍后再试。")
	}
	data, _ := json.Marshal(map[string]string{"action": "redeem", "ticket": ticket, "scope": scope})
	request, err := http.NewRequestWithContext(ctx, "POST", g.forumURL, strings.NewReader(string(data)))
	if err != nil {
		return ident, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	unavailable := fail(503, "forum_unavailable", "社区身份验证暂时不可用，请稍后重试。")
	resp, err := g.forum.Do(request)
	if err != nil {
		return ident, unavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 || resp.StatusCode == 410 || resp.StatusCode == 403 {
		return ident, unauthorized()
	}
	var signed struct {
		OK    bool     `json:"ok"`
		Scope string   `json:"scope"`
		User  Identity `json:"user"`
	}
	mt, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8193))
	if resp.StatusCode != 200 || mt != "application/json" || err != nil || len(body) > 8192 || json.Unmarshal(body, &signed) != nil || !signed.OK || signed.Scope != scope || !validUID(signed.User.UID) {
		return ident, unavailable
	}
	ident = signed.User
	ident.Admin = scope == "portal" && ident.Admin && g.admins[ident.UID]
	return ident, nil
}

type endpoint func(http.ResponseWriter, *http.Request, Identity) error

func (g *Service) desktop(next endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, "Bearer ") || r.Header.Get("Origin") != "" {
			respondError(w, unauthorized())
			return
		}
		ident, err := g.redeem(r.Context(), strings.TrimPrefix(header, "Bearer "), "desktop")
		if err == nil {
			err = next(w, r, ident)
		}
		if err != nil {
			respondError(w, err)
		}
	}
}
func (g *Service) routes() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := g.store.db.PingContext(ctx); err != nil {
			respondError(w, err)
			return
		}
		reply(w, 200, map[string]any{"ok": true, "service": "ycide-ai"})
	})
	m.HandleFunc("GET /v1/quota", g.desktop(func(w http.ResponseWriter, r *http.Request, id Identity) error {
		b, err := g.store.balance(r.Context(), id.UID)
		if err == nil {
			reply(w, 200, b)
		}
		return err
	}))
	m.HandleFunc("POST /v1/chat/completions", g.desktop(g.chat))
	g.consoleRoutes(m)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
		m.ServeHTTP(w, r)
	})
}
func required(name string) string {
	value := strings.TrimSpace(os.Getenv(name))
	if dir := os.Getenv("CREDENTIALS_DIRECTORY"); dir != "" && (name == "DEEPSEEK_API_KEY" || name == "YCIDE_DB_PASSWORD") {
		raw, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			log.Fatal("missing credential " + name)
		}
		value = strings.TrimRight(string(raw), "\r\n")
		if name != "YCIDE_DB_PASSWORD" {
			value = strings.TrimSpace(value)
		}
	}
	if value == "" {
		log.Fatal("missing " + name)
	}
	return value
}
func main() {
	mode := ""
	if len(os.Args) > 1 {
		mode = os.Args[1]
		if len(os.Args) != 2 || (mode != "--check" && mode != "--check-db") {
			log.Fatal("usage: ycide-ai-gateway [--check | --check-db]")
		}
	}
	socket := os.Getenv("YCIDE_DB_SOCKET")
	db, err := openDatabase(required("YCIDE_DB_USER"), required("YCIDE_DB_PASSWORD"), required("YCIDE_DB_NAME"), socket)
	if err != nil {
		log.Fatal("MySQL 配置无效，请检查套接字路径、数据库名与用户名")
	}
	defer db.Close()
	if mode == "--check-db" {
		if err := checkDatabase(context.Background(), db); err != nil {
			log.Fatal(err)
		}
		return
	}
	admins := make(map[int64]bool)
	for _, part := range strings.Split(required("YCIDE_ADMIN_UIDS"), ",") {
		id, e := strconv.ParseInt(strings.TrimSpace(part), 10, 64)
		if e != nil || !validUID(id) {
			log.Fatal("invalid YCIDE_ADMIN_UIDS")
		}
		admins[id] = true
	}
	g := newService(Store{db}, required("DEEPSEEK_API_KEY"), admins, os.Getenv("YCIDE_LOCAL_FORUM") == "1")
	if mode == "--check" {
		if err := g.check(); err != nil {
			log.Fatal(err)
		}
		return
	}
	if err = g.store.init(context.Background()); err != nil {
		log.Print(databaseProblem(err))
		os.Exit(1)
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	go func() {
		tick := time.NewTicker(30 * time.Second)
		defer tick.Stop()
		for {
			if e := g.store.maintain(ctx); e != nil && ctx.Err() == nil {
				if needsSocketRebind(socket, e) {
					log.Print("MySQL 套接字已失效，正在结束请求并由 systemd 重新挂载")
					cancel()
					return
				}
				logFault("maintenance", e)
			}
			g.console.expire()
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
			}
		}
	}()
	server := &http.Server{Addr: gatewayAddr, Handler: g.routes(), ReadHeaderTimeout: 6 * time.Second, ReadTimeout: 40 * time.Second, WriteTimeout: 5 * time.Minute, IdleTimeout: 75 * time.Second, MaxHeaderBytes: 16384}
	done := make(chan struct{})
	go func() {
		<-ctx.Done()
		shutdown, stop := context.WithTimeout(context.Background(), 5*time.Minute)
		defer stop()
		_ = server.Shutdown(shutdown)
		close(done)
	}()
	fmt.Println("ycIDE AI gateway listening on " + gatewayAddr)
	if err = server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("could not listen on " + gatewayAddr)
	}
	<-done
}
