package main

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"embed"
	"errors"
	"io/fs"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed web/*
var web embed.FS

const cookieName = "__Host-ycide_ai"

type session struct {
	user    Identity
	csrf    string
	expires time.Time
}
type sessions struct {
	mu      sync.Mutex
	entries map[string]session
}

func (s *sessions) expire() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, item := range s.entries {
		if time.Now().After(item.expires) {
			delete(s.entries, id)
		}
	}
}
func (s *sessions) start(id string, person Identity) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.entries == nil {
		s.entries = make(map[string]session)
	}
	if len(s.entries) >= 10000 {
		return false
	}
	s.entries[id] = session{user: person, csrf: newID(), expires: time.Now().Add(15 * time.Minute)}
	return true
}
func (s *sessions) find(r *http.Request) (session, bool) {
	c, err := r.Cookie(cookieName)
	if err != nil || !validID(c.Value) {
		return session{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	item, ok := s.entries[c.Value]
	return item, ok && time.Now().Before(item.expires)
}
func (g *Service) portal(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 2048)
	if r.Header.Get("Origin") != forumOrigin || r.ParseForm() != nil {
		http.Error(w, "请从社区额度入口重新打开。", 403)
		return
	}
	id, err := g.redeem(r.Context(), r.PostForm.Get("ticket"), "portal")
	if err != nil {
		http.Redirect(w, r, "/console/?expired=1", 303)
		return
	}
	token := newID()
	if !g.console.start(token, id) {
		respondError(w, fail(503, "busy", "当前服务繁忙，请稍后再试。"))
		return
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", MaxAge: 900, Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	http.Redirect(w, r, "/console/", http.StatusSeeOther)
}
func (g *Service) consoleRoutes(m *http.ServeMux) {
	static, _ := fs.Sub(web, "web")
	m.Handle("GET /console/", http.StripPrefix("/console/", http.FileServerFS(static)))
	m.HandleFunc("POST /console/login", g.portal)
	m.HandleFunc("GET /console/info", func(w http.ResponseWriter, r *http.Request) {
		item, ok := g.console.find(r)
		if !ok {
			respondError(w, unauthorized())
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
		defer cancel()
		view, err := g.store.overview(ctx, item, r.URL.Query().Get("uid"), r.URL.Query().Get("winners"))
		if err != nil {
			respondError(w, err)
			return
		}
		reply(w, 200, view)
	})
	m.HandleFunc("POST /console/action", func(w http.ResponseWriter, r *http.Request) {
		item, ok := g.console.find(r)
		if !ok {
			respondError(w, unauthorized())
			return
		}
		if r.Header.Get("Origin") != publicOrigin || subtle.ConstantTimeCompare([]byte(item.csrf), []byte(r.Header.Get("X-CSRF-Token"))) != 1 {
			respondError(w, fail(403, "csrf", "请刷新页面后重试。"))
			return
		}
		var a Action
		if err := decode(w, r, 4096, &a); err != nil {
			respondError(w, err)
			return
		}
		var err error
		switch a.Action {
		case "logout":
			c, _ := r.Cookie(cookieName)
			g.console.mu.Lock()
			delete(g.console.entries, c.Value)
			g.console.mu.Unlock()
			http.SetCookie(w, &http.Cookie{Name: cookieName, Path: "/", MaxAge: -1, Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode})
		case "join":
			err = g.store.join(r.Context(), item.user.UID, a.ID)
		default:
			if !item.user.Admin {
				respondError(w, fail(403, "forbidden", "需要管理员权限。"))
				return
			}
			err = g.store.admin(r.Context(), item.user.UID, a)
		}
		if err != nil {
			respondError(w, err)
			return
		}
		reply(w, 200, map[string]bool{"ok": true})
	})
}

type Entry struct {
	UID       int64  `json:"uid"`
	RequestID string `json:"requestId,omitempty"`
	Delta     int64  `json:"delta"`
	Note      string `json:"note"`
	Time      int64  `json:"time"`
}
type Review struct {
	UID       int64  `json:"uid"`
	Status    string `json:"status"`
	RequestID string `json:"requestId"`
	Model     string `json:"model"`
	Reserved  int64  `json:"reserved"`
	Reason    string `json:"reason"`
	Time      int64  `json:"time"`
}
type AdminView struct {
	Policy  Policy   `json:"policy"`
	Today   int64    `json:"today"`
	Held    int64    `json:"held"`
	Account *Wallet  `json:"account,omitempty"`
	Winners []int64  `json:"winners,omitempty"`
	Changes []Entry  `json:"changes"`
	History []Entry  `json:"history,omitempty"`
	Review  []Review `json:"review"`
}
type View struct {
	Identity  Identity   `json:"user"`
	CSRF      string     `json:"csrf"`
	Now       int64      `json:"now"`
	Balance   Balance    `json:"balance"`
	Ledger    []Entry    `json:"ledger"`
	Pending   []Review   `json:"pending,omitempty"`
	Campaigns []Campaign `json:"campaigns"`
	Admin     *AdminView `json:"admin,omitempty"`
}

func each(ctx context.Context, db *sql.DB, scan func(*sql.Rows) error, q string, args ...any) error {
	rows, err := db.QueryContext(ctx, q, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err = scan(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}
func (s Store) ledger(ctx context.Context, uid int64) ([]Entry, error) {
	var history []Entry
	err := each(ctx, s.db, func(row *sql.Rows) error {
		var e Entry
		var ref string
		if err := row.Scan(&e.UID, &e.Delta, &e.Note, &e.Time, &ref); err != nil {
			return err
		}
		if id, ok := strings.CutPrefix(ref, "request:"); ok {
			e.RequestID = id
		}
		history = append(history, e)
		return nil
	}, "SELECT uid,delta,note,created,ref FROM ai_ledger WHERE uid=? ORDER BY id DESC LIMIT 50", uid)
	return history, err
}

// 普通账号只读取自己的预留。管理员队列只展示需要人工处理的请求。
func (s Store) outstanding(ctx context.Context, uid int64, adminQueue bool) ([]Review, error) {
	q := "SELECT uid,request_id,model,reserved,reason,created,status FROM ai_request "
	var args []any
	if adminQueue {
		q += "WHERE status='review' ORDER BY created LIMIT 50"
	} else {
		q += "WHERE uid=? AND status IN ('pending','review') ORDER BY created DESC LIMIT 50"
		args = append(args, uid)
	}
	var result []Review
	err := each(ctx, s.db, func(row *sql.Rows) error {
		var item Review
		if err := row.Scan(&item.UID, &item.RequestID, &item.Model, &item.Reserved, &item.Reason, &item.Time, &item.Status); err != nil {
			return err
		}
		result = append(result, item)
		return nil
	}, q, args...)
	return result, err
}
func (s Store) overview(ctx context.Context, item session, lookup, winners string) (View, error) {
	v := View{Identity: item.user, CSRF: item.csrf, Now: time.Now().Unix()}
	uid := item.user.UID
	var err error
	if v.Balance, err = s.balance(ctx, uid); err != nil {
		return v, err
	}
	if v.Ledger, err = s.ledger(ctx, uid); err != nil {
		return v, err
	}
	if v.Balance.Held > 0 {
		if v.Pending, err = s.outstanding(ctx, uid, false); err != nil {
			return v, err
		}
	}
	err = each(ctx, s.db, func(row *sql.Rows) error {
		var c Campaign
		if e := row.Scan(&c.ID, &c.Title, &c.Kind, &c.Amount, &c.Slots, &c.Starts, &c.Ends, &c.Status, &c.Participants, &c.Winners, &c.Joined, &c.Won); e != nil {
			return e
		}
		v.Campaigns = append(v.Campaigns, c)
		return nil
	}, `SELECT c.id,c.title,c.kind,c.amount,c.slots,c.starts,c.ends,c.status,c.participants,c.winners,e.uid IS NOT NULL,COALESCE(e.won,0)
    FROM ai_campaign c LEFT JOIN ai_entry e ON c.id=e.campaign AND e.uid=?
    WHERE c.status='open' OR e.uid IS NOT NULL OR ?
    ORDER BY (c.status='open') DESC,c.id DESC LIMIT 100`, uid, item.user.Admin)
	if err != nil || !item.user.Admin {
		return v, err
	}
	a := &AdminView{}
	v.Admin = a
	if a.Policy, err = readPolicy(ctx, s.db, ""); err != nil {
		return v, err
	}
	err = s.db.QueryRowContext(ctx, "SELECT used,held FROM ai_daily WHERE day=?", dayOf(time.Now())).Scan(&a.Today, &a.Held)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return v, err
	}
	if lookup != "" {
		id, e := strconv.ParseInt(lookup, 10, 64)
		if e != nil || !validUID(id) {
			return v, invalid()
		}
		account, e := readWallet(ctx, s.db, id, "")
		if e != nil {
			return v, e
		}
		a.Account = &account
		if a.History, e = s.ledger(ctx, id); e != nil {
			return v, e
		}
	}
	if winners != "" {
		id, e := strconv.ParseInt(winners, 10, 64)
		if e != nil || id < 1 {
			return v, invalid()
		}
		if err = each(ctx, s.db, func(row *sql.Rows) error {
			var winner int64
			if err := row.Scan(&winner); err != nil {
				return err
			}
			a.Winners = append(a.Winners, winner)
			return nil
		},
			"SELECT uid FROM ai_entry WHERE campaign=? AND won=1 ORDER BY uid LIMIT 1000", id); err != nil {
			return v, err
		}
	}
	err = each(ctx, s.db, func(row *sql.Rows) error {
		var entry Entry
		if err := row.Scan(&entry.UID, &entry.Note, &entry.Time); err != nil {
			return err
		}
		a.Changes = append(a.Changes, entry)
		return nil
	}, "SELECT actor,details,created FROM ai_audit ORDER BY id DESC LIMIT 50")
	if err != nil {
		return v, err
	}
	a.Review, err = s.outstanding(ctx, 0, true)
	return v, err
}
