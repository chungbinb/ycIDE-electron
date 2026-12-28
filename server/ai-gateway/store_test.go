package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
)

// 可选集成测试只连接回环地址，为每项测试新建独立的随机数据库。
func testStore(t *testing.T) Store {
	t.Helper()
	password := os.Getenv("YCIDE_TEST_MYSQL_PASSWORD")
	if password == "" {
		t.Skip("请为独立的本机测试 MySQL 设置 YCIDE_TEST_MYSQL_PASSWORD")
	}
	cfg := mysql.NewConfig()
	cfg.User = "root"
	cfg.Passwd = password
	cfg.Net = "tcp"
	cfg.Addr = "127.0.0.1:46407"
	connect := func() *sql.DB {
		c, err := mysql.NewConnector(cfg)
		if err != nil {
			t.Fatal(err)
		}
		return sql.OpenDB(c)
	}
	admin := connect()
	t.Cleanup(func() { admin.Close() })
	name := "ycide_test_" + newID()
	if _, err := admin.Exec("CREATE DATABASE " + name + " CHARACTER SET utf8mb4"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, e := admin.Exec("DROP DATABASE " + name); e != nil {
			t.Error(e)
		}
	})
	cfg.DBName = name
	s := Store{connect()}
	t.Cleanup(func() { s.db.Close() })
	s.db.SetMaxOpenConns(15)
	ctx := t.Context()
	if err := s.init(ctx); err != nil {
		t.Fatal(err)
	}
	if err := s.init(ctx); err != nil {
		t.Fatal(err)
	}
	if st, err := s.balance(ctx, 1); err != nil || st.Enabled || st.Available != 0 {
		t.Fatal("fresh store must be closed", err)
	}
	mustAdmin(t, s, Action{Action: "policy", Policy: Policy{Enabled: true, DailyCap: 500000, OutputLimit: 8192, RPM: 60}})
	return s
}
func mustAdmin(t *testing.T, s Store, a Action) {
	t.Helper()
	if a.Operation == "" {
		a.Operation = newID()
	}
	if err := s.admin(t.Context(), 1, a); err != nil {
		t.Fatal(err)
	}
}
func walletCheck(t *testing.T, s Store, id, available, held, used int64) {
	t.Helper()
	w, err := s.balance(t.Context(), id)
	if err != nil || w.Available != available || w.Held != held || w.Used != used {
		t.Fatalf("wallet=%+v err=%v want %d/%d/%d", w, err, available, held, used)
	}
}
func expectedProblem(t *testing.T, err error, code string) {
	t.Helper()
	var p *problem
	if !errors.As(err, &p) || p.Code != code {
		t.Errorf("want problem %s got %v", code, err)
	}
}
func parallel(n int, fn func(int)) {
	ready := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Go(func() { <-ready; fn(i) })
	}
	close(ready)
	wg.Wait()
}
func TestReserveConcurrentlyAndReconcile(t *testing.T) {
	s := testStore(t)
	ctx := t.Context()
	op := Action{Action: "adjust", Delta: 10000, UID: 13, Note: "首笔赠送", Operation: newID()}
	mustAdmin(t, s, op)
	expectedProblem(t, s.admin(ctx, 1, op), "duplicate")
	walletCheck(t, s, 13, 10000, 0, 0)
	var success atomic.Int32
	receipts := make(chan Receipt, 18)
	parallel(18, func(i int) {
		r, e := s.reserve(ctx, 13, newID(), flash, 1000, 4000)
		if e == nil {
			success.Add(1)
			receipts <- r
		} else {
			expectedProblem(t, e, "concurrency")
		}
	})
	if success.Load() != 2 {
		t.Fatal(success.Load())
	}
	walletCheck(t, s, 13, 0, 10000, 0)
	one, two := <-receipts, <-receipts
	parallel(5, func(int) {
		if err := s.settle(ctx, one, Usage{301, 29, 330}, ""); err != nil {
			t.Error(err)
		}
	})
	walletCheck(t, s, 13, 4670, 5000, 330)
	if err := s.settle(ctx, two, Usage{}, "rejected"); err != nil {
		t.Fatal(err)
	}
	walletCheck(t, s, 13, 9670, 0, 330)
	_, err := s.reserve(ctx, 13, one.ID, flash, 10, 30)
	expectedProblem(t, err, "duplicate")
	r, err := s.reserve(ctx, 13, newID(), flash, 2000, 99999)
	if err != nil || r.Output != 7670 {
		t.Fatal(r, err)
	}
	if err = s.settle(ctx, r, Usage{}, "missing_usage"); err != nil {
		t.Fatal(err)
	}
	walletCheck(t, s, 13, 0, 9670, 330)
	mustAdmin(t, s, Action{Action: "resolve", UID: 13, RequestID: r.ID, Charge: 112, Note: "上游核定"})
	walletCheck(t, s, 13, 9558, 0, 442)
	mustAdmin(t, s, Action{Action: "block", UID: 13, Blocked: true, Note: "测试暂停"})
	_, err = s.reserve(ctx, 13, newID(), flash, 10, 100)
	expectedProblem(t, err, "blocked")
	_, err = s.reserve(ctx, 14, newID(), flash, 10, 100)
	expectedProblem(t, err, "quota_exhausted")
	_, err = s.reserve(ctx, 14, newID(), pro, 10, 100)
	expectedProblem(t, err, "model_disabled")
	var used, held int64
	if err = s.db.QueryRow("SELECT used,held FROM ai_daily").Scan(&used, &held); err != nil || used != 442 || held != 0 {
		t.Fatal(used, held, err)
	}
}
func TestFirstComeAndLottery(t *testing.T) {
	s := testStore(t)
	ctx := t.Context()
	for i, kind := range []string{"first", "lottery"} {
		id := int64(i + 1)
		now := time.Now().Unix()
		mustAdmin(t, s, Action{Action: "create", Campaign: Campaign{Title: "试用", Kind: kind, Amount: 888, Slots: 5, Ends: now + 600}})
		start := int64((i + 1) * 100)
		var count atomic.Int32
		parallel(72, func(n int) {
			err := s.join(ctx, start+int64(n%24), id)
			if err == nil {
				count.Add(1)
				return
			}
			var p *problem
			if !errors.As(err, &p) || p.Code != "closed" && p.Code != "duplicate" {
				t.Error(err)
			}
		})
		if kind == "lottery" {
			if count.Load() != 24 {
				t.Fatal(count.Load())
			}
			expectedProblem(t, s.admin(ctx, 1, Action{Action: "close", ID: id, Operation: newID()}), "cannot_close")
			mustAdmin(t, s, Action{Action: "block", UID: start, Note: "开奖前暂停", Blocked: true})
			if err := s.finishCampaign(ctx, id, now); err != nil {
				t.Fatal(err)
			}
			walletCheck(t, s, start, 0, 0, 0)
			parallel(4, func(int) {
				if err := s.finishCampaign(ctx, id, now+601); err != nil {
					t.Error(err)
				}
			})
			walletCheck(t, s, start, 0, 0, 0)
		} else if count.Load() != 5 {
			t.Fatal(count.Load())
		}
		var n, total int
		if err := s.db.QueryRow("SELECT COUNT(*),SUM(delta) FROM ai_ledger WHERE ref=?", fmt.Sprintf("campaign:%d", id)).Scan(&n, &total); err != nil || n != 5 || total != 4440 {
			t.Fatal(err, n, total)
		}
		page, err := s.overview(ctx, session{user: Identity{UID: start, Admin: true}}, "101", fmt.Sprint(id))
		if err != nil || len(page.Admin.Winners) != 5 || page.Campaigns[0].Status != "finished" {
			t.Fatal(err, page)
		}
		plain, err := s.overview(ctx, session{user: Identity{UID: start}}, "101", "1")
		if err != nil || plain.Admin != nil || plain.Balance.UID != start {
			t.Fatal(err, plain)
		}
	}
}
func TestSharedDailyLimitAndStaleRequest(t *testing.T) {
	s := testStore(t)
	ctx := context.Background()
	mustAdmin(t, s, Action{Action: "policy", Policy: Policy{Enabled: true, DailyCap: 1300, OutputLimit: 2000, RPM: 1}})
	for _, uid := range []int64{1, 2} {
		mustAdmin(t, s, Action{Action: "adjust", UID: uid, Delta: 2000, Note: "演示"})
	}
	r, err := s.reserve(ctx, 1, newID(), flash, 400, 2000)
	if err != nil || r.Output != 900 {
		t.Fatal(err, r)
	}
	_, err = s.reserve(ctx, 2, newID(), flash, 10, 20)
	expectedProblem(t, err, "daily_cap")
	_, err = s.reserve(ctx, 1, newID(), flash, 10, 20)
	expectedProblem(t, err, "rate_limited")
	if _, err = s.db.Exec("UPDATE ai_request SET created=created-601"); err != nil {
		t.Fatal(err)
	}
	if err = s.maintain(ctx); err != nil {
		t.Fatal(err)
	}
	mustAdmin(t, s, Action{Action: "resolve", UID: 1, Charge: 0, RequestID: r.ID, Note: "中断退回"})
	walletCheck(t, s, 1, 2000, 0, 0)
}
