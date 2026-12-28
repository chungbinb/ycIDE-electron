package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestOutstandingAndReceiptsByIdentity(t *testing.T) {
	s := testStore(t)
	ctx := t.Context()
	for _, uid := range []int64{12, 13} {
		mustAdmin(t, s, Action{Action: "adjust", UID: uid, Delta: 50000, Note: "测试赠送"})
	}
	a, err := s.reserve(ctx, 12, newID(), flash, 400, 1000)
	if err != nil {
		t.Fatal(err)
	}
	b, err := s.reserve(ctx, 13, newID(), flash, 400, 1000)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.settle(ctx, b, Usage{}, "missing_usage"); err != nil {
		t.Fatal(err)
	}
	for _, uid := range []int64{12, 13} {
		view, err := s.overview(ctx, session{user: Identity{UID: uid}}, "13", "1")
		if err != nil || view.Admin != nil || len(view.Pending) != 1 || view.Pending[0].UID != uid || view.Pending[0].Reserved != 1400 {
			t.Fatal(view, err)
		}
		if view.Pending[0].Status != map[int64]string{12: "pending", 13: "review"}[uid] {
			t.Fatal(view)
		}
	}
	admin, err := s.overview(ctx, session{user: Identity{UID: 1, Admin: true}}, "", "")
	if err != nil || len(admin.Admin.Review) != 1 || admin.Admin.Review[0].RequestID != b.ID || len(admin.Pending) != 0 {
		t.Fatal(admin, err)
	}
	if err = s.settle(ctx, a, Usage{101, 7, 108}, ""); err != nil {
		t.Fatal(err)
	}
	credit := Action{Action: "resolve", UID: 13, RequestID: b.ID, Charge: 1401, Note: "数量异常", Operation: newID()}
	expectedProblem(t, s.admin(ctx, 1, credit), "not_reviewable")
	credit.Charge = 126
	mustAdmin(t, s, credit)
	expectedProblem(t, s.admin(ctx, 1, credit), "not_reviewable")
	for _, r := range []Receipt{a, b} {
		view, err := s.overview(ctx, session{user: Identity{UID: r.UID}}, "", "")
		if err != nil || len(view.Pending) > 0 || len(view.Ledger) != 2 || view.Ledger[0].RequestID != r.ID || view.Ledger[1].RequestID != "" {
			t.Fatal(view, err)
		}
	}
	walletCheck(t, s, 12, 49892, 0, 108)
	walletCheck(t, s, 13, 49874, 0, 126)
}

func TestDeploymentCheck(t *testing.T) {
	s := testStore(t)
	var bbsOK, modelOK atomic.Bool
	bbsOK.Store(true)
	modelOK.Store(true)
	handler := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/status":
			var payload map[string]string
			if r.Method != "POST" || r.Header.Get("Authorization") != "" || json.NewDecoder(r.Body).Decode(&payload) != nil || len(payload) != 1 || payload["action"] != "status" {
				t.Error("forum check")
			}
			reply(w, 200, map[string]any{"ok": bbsOK.Load(), "service": "ycideai"})
		case "/models":
			if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer mock-test-key" {
				t.Error("expected model list")
			}
			if !modelOK.Load() {
				http.Error(w, "private", 401)
				return
			}
			reply(w, 200, map[string]any{"data": []any{map[string]string{"id": flash}}})
		default:
			t.Error("unexpected request")
			w.WriteHeader(400)
		}
	}))
	defer handler.Close()
	g := newService(s, "mock-test-key", nil, false)
	g.forum = handler.Client()
	g.provider = handler.Client()
	g.forumURL = handler.URL + "/status"
	g.deepseekURL = handler.URL + "/chat/completions"
	if err := g.check(); err != nil {
		t.Fatal(err)
	}
	modelOK.Store(false)
	if err := g.check(); err == nil || strings.Contains(err.Error(), "private") || !strings.Contains(err.Error(), "401") {
		t.Fatal(err)
	}
	bbsOK.Store(false)
	if err := g.check(); err == nil || !strings.Contains(err.Error(), "论坛") {
		t.Fatal(err)
	}
}

func TestDailyBoundaryAndRefund(t *testing.T) {
	before := time.Date(2026, 12, 31, 15, 59, 59, 0, time.UTC)
	if dayOf(before) != 20261231 || dayOf(before.Add(time.Second)) != 20270101 {
		t.Fatal("daily timezone")
	}
	s := testStore(t)
	ctx := context.Background()
	mustAdmin(t, s, Action{Action: "adjust", UID: 17, Delta: 9000, Note: "额度"})
	r, err := s.reserve(ctx, 17, newID(), flash, 1024, 4096)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("UPDATE ai_daily SET day=19990101"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("UPDATE ai_request SET day=19990101"); err != nil {
		t.Fatal(err)
	}
	if err = s.settle(ctx, r, Usage{1, 4, 5}, ""); err != nil {
		t.Fatal(err)
	}
	var held, used int64
	if err = s.db.QueryRow("SELECT held,used FROM ai_daily WHERE day=19990101").Scan(&held, &used); err != nil || held != 0 || used != 5 {
		t.Fatal(err, held, used)
	}
	walletCheck(t, s, 17, 8995, 0, 5)
}
