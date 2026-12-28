package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const fakeTicket = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
const chatJSON = `{"model":"deepseek-flash","messages":[{"role":"user","content":"你好"}],"stream":true,"uid":99,"max_tokens":100000,"api_key":"not-allowed","endpoint":"https://nowhere.invalid"}`

func fakeGateway(t *testing.T, s Store, serve http.HandlerFunc) *Service {
	t.Helper()
	bbs := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("unexpected forum credentials")
		}
		var j map[string]string
		if json.NewDecoder(r.Body).Decode(&j) != nil || j["action"] != "redeem" || j["ticket"] != fakeTicket {
			w.WriteHeader(410)
			return
		}
		reply(w, 200, map[string]any{"ok": true, "scope": j["scope"], "user": Identity{UID: 7, Username: "测试", Admin: true}})
	}))
	ds := httptest.NewTLSServer(serve)
	t.Cleanup(bbs.Close)
	t.Cleanup(ds.Close)
	g := newService(s, "test-provider-key", map[int64]bool{7: true}, false)
	g.forum = bbs.Client()
	g.forumURL = bbs.URL
	g.forum.CheckRedirect = refuseRedirect
	g.provider = ds.Client()
	g.deepseekURL = ds.URL
	g.provider.CheckRedirect = refuseRedirect
	return g
}
func chatCall(h http.Handler, data, key string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/v1/chat/completions", strings.NewReader(data))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Request-ID", key)
	req.Header.Set("Authorization", "Bearer "+fakeTicket)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}
func TestNormalizesDeepSeek(t *testing.T) {
	var c completion
	if err := json.Unmarshal([]byte(chatJSON), &c); err != nil {
		t.Fatal(err)
	}
	if bound, err := c.prepare(); err != nil || bound < 100 || bound > 1000 || !c.StreamOptions["include_usage"] {
		t.Fatal(c, bound, err)
	}
	for _, body := range []string{
		`{"model":"unavailable","messages":[{"role":"user","content":"ok"}]}`,
		`{"model":"deepseek-flash","messages":[{"role":"user","content":"hi"}],"tools":[{"type":"web_search"}]}`,
		`{"model":"deepseek-flash","messages":[{"role":"user","content":[{"type":"image_url","image_url":{"url":"https://example.com/pic"}}]}]}`,
		`{"model":"deepseek-flash","messages":[{"role":"user","content":"hi"}],"max_tokens":-10}`,
		`{"model":"deepseek-flash","messages":[{"role":"user","content":[{"type":"file","file":{"file_id":"x"}}]}]}`,
	} {
		var req completion
		if err := json.Unmarshal([]byte(body), &req); err != nil {
			t.Fatal(err)
		}
		if _, err := req.prepare(); err == nil {
			t.Errorf("expected rejection: %s", body)
		}
	}
}
func TestChatGateway(t *testing.T) {
	s := testStore(t)
	var calls atomic.Int32
	g := fakeGateway(t, s, func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("Authorization") != "Bearer test-provider-key" || bytes.Contains(body, []byte(fakeTicket)) || bytes.Contains(body, []byte("api_key")) || bytes.Contains(body, []byte("endpoint")) || bytes.Contains(body, []byte("uid")) || r.Header.Get("Cookie") != "" {
			t.Error("leaked credentials or fields")
		}
		var request completion
		if err := json.Unmarshal(body, &request); err != nil || request.MaxTokens > 8192 {
			t.Error("bad request")
		}
		switch calls.Add(1) {
		case 1:
			if !request.StreamOptions["include_usage"] {
				t.Error("missing usage flag")
			}
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"好\"}}]}\r\n\r\n")
			w.(http.Flusher).Flush()
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":40,\"completion_tokens\":12,\"total_tokens\":52}}\r\n\r\ndata: [DONE]\r\n\r\n")
		case 2:
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"choices":[{"message":{"content":"好"}}],"usage":{"prompt_tokens":90,"completion_tokens":12,"total_tokens":102}}`)
		case 3:
			w.WriteHeader(429)
			fmt.Fprint(w, "test-provider-key")
		case 4:
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"半\"}}]}\n\n")
		case 5:
			http.Redirect(w, r, "https://invalid.example/", 307)
		default:
			t.Error("provider contacted unexpectedly")
		}
	})
	routes := g.routes()
	key := newID()
	if w := chatCall(routes, chatJSON, key); w.Code != 402 || calls.Load() != 0 {
		t.Fatal(w.Code, w.Body)
	}
	mustAdmin(t, s, Action{UID: 7, Action: "adjust", Note: "测试", Delta: 20000})
	w := chatCall(routes, chatJSON, key)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "好") || !strings.Contains(w.Body.String(), "[DONE]") {
		t.Fatal(w.Code, w.Body)
	}
	if w = chatCall(routes, chatJSON, key); w.Code != 409 || calls.Load() != 1 {
		t.Fatal(w.Code, w.Body)
	}
	walletCheck(t, s, 7, 19948, 0, 52)
	walletCheck(t, s, 99, 0, 0, 0)
	w = chatCall(routes, strings.Replace(chatJSON, "true", "false", 1), newID())
	if w.Code != 200 || !strings.Contains(w.Body.String(), "好") {
		t.Fatal(w.Code, w.Body)
	}
	walletCheck(t, s, 7, 19846, 0, 154)
	w = chatCall(routes, chatJSON, newID())
	if w.Code != 502 || strings.Contains(w.Body.String(), "test-provider-key") {
		t.Fatal(w.Code, w.Body)
	}
	walletCheck(t, s, 7, 19846, 0, 154)
	w = chatCall(routes, chatJSON, newID())
	if !strings.Contains(w.Body.String(), "pending_review") {
		t.Fatal(w.Body)
	}
	review, err := s.overview(t.Context(), session{user: Identity{UID: 7, Admin: true}}, "7", "")
	if err != nil || len(review.Admin.Review) != 1 || review.Balance.Held == 0 {
		t.Fatal(review, err)
	}
	if w = chatCall(routes, chatJSON, newID()); w.Code != 502 {
		t.Fatal(w.Code)
	}
}
func TestPortalPermissions(t *testing.T) {
	s := testStore(t)
	g := fakeGateway(t, s, func(w http.ResponseWriter, r *http.Request) { t.Error("unexpected upstream") })
	routes := g.routes()
	if user, e := g.redeem(t.Context(), fakeTicket, "desktop"); e != nil || user.Admin {
		t.Fatal("desktop gained admin", e)
	}
	login := func(origin string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/console/login", strings.NewReader("ticket="+fakeTicket))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		routes.ServeHTTP(w, r)
		return w
	}
	if login("https://unknown.invalid").Code != 403 {
		t.Fatal("invalid console origin accepted")
	}
	for _, admin := range []bool{false, true} {
		g.admins[7] = admin
		result := login(forumOrigin)
		if result.Code != 303 {
			t.Fatal(result.Code)
		}
		c := result.Result().Cookies()[0]
		if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode {
			t.Fatal("cookie flags")
		}
		info := httptest.NewRequest("GET", "/console/info", nil)
		info.AddCookie(c)
		resp := httptest.NewRecorder()
		routes.ServeHTTP(resp, info)
		var page View
		if json.Unmarshal(resp.Body.Bytes(), &page) != nil || page.Identity.Admin != admin || page.CSRF == "" {
			t.Fatal("identity mismatch")
		}
		act := func(csrf string) int {
			body, _ := json.Marshal(Action{Action: "adjust", UID: 88, Note: "管理测试", Delta: 222, Operation: newID()})
			r := httptest.NewRequest("POST", "/console/action", bytes.NewReader(body))
			r.Header.Set("Origin", publicOrigin)
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("X-CSRF-Token", csrf)
			r.AddCookie(c)
			w := httptest.NewRecorder()
			routes.ServeHTTP(w, r)
			return w.Code
		}
		if act("invalid") != 403 || act(page.CSRF) != map[bool]int{false: 403, true: 200}[admin] {
			t.Fatal("permission mismatch")
		}
	}
	walletCheck(t, s, 88, 222, 0, 0)
}
func TestDisconnectedClientStillSettles(t *testing.T) {
	s := testStore(t)
	mustAdmin(t, s, Action{UID: 7, Action: "adjust", Delta: 5000, Note: "测试"})
	entered := make(chan struct{})
	resume := make(chan struct{})
	g := fakeGateway(t, s, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"一\"}}]}\n\n")
		w.(http.Flusher).Flush()
		close(entered)
		<-resume
		fmt.Fprint(w, "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":28,\"completion_tokens\":8,\"total_tokens\":36}}\n\ndata: [DONE]\n\n")
	})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	req := httptest.NewRequest("POST", "/v1/chat/completions", strings.NewReader(chatJSON)).WithContext(ctx)
	req.Header.Set("Authorization", "Bearer "+fakeTicket)
	req.Header.Set("Content-Type", "application/json")
	complete := make(chan struct{})
	go func() { g.routes().ServeHTTP(httptest.NewRecorder(), req); close(complete) }()
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		close(resume)
		t.Fatal("request did not start")
	}
	cancel()
	close(resume)
	<-complete
	walletCheck(t, s, 7, 4964, 0, 36)
}
