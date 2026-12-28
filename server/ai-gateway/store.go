package main

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
)

//go:embed schema.sql
var schema string

type Store struct{ db *sql.DB }

type Policy struct {
	Enabled     bool  `json:"enabled"`
	Pro         bool  `json:"pro"`
	DailyCap    int64 `json:"dailyCap"`
	OutputLimit int64 `json:"outputLimit"`
	RPM         int   `json:"rpm"`
}
type Wallet struct {
	UID       int64 `json:"uid"`
	Available int64 `json:"available"`
	Held      int64 `json:"held"`
	Used      int64 `json:"used"`
	Blocked   bool  `json:"blocked"`
}
type Balance struct {
	Wallet
	Enabled bool `json:"enabled"`
	Pro     bool `json:"pro"`
}
type Receipt struct {
	UID      int64
	ID       string
	Model    string
	Output   int64
	Reserved int64
}
type Usage struct {
	Input  int64 `json:"prompt_tokens"`
	Output int64 `json:"completion_tokens"`
	Total  int64 `json:"total_tokens"`
}

var china = time.FixedZone("Asia/Shanghai", 8*3600)

func dayOf(now time.Time) int {
	y, m, d := now.In(china).Date()
	return y*10000 + int(m)*100 + d
}

type dbReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func (s Store) init(ctx context.Context) error {
	for _, statement := range strings.Split(schema, ";") {
		if strings.TrimSpace(statement) == "" {
			continue
		}
		if _, err := s.db.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}
func (s Store) transact(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}
func readPolicy(ctx context.Context, db dbReader, lock string) (Policy, error) {
	var p Policy
	err := db.QueryRowContext(ctx, "SELECT enabled,pro_enabled,daily_cap,output_limit,rpm FROM ai_policy WHERE id=1"+lock).Scan(&p.Enabled, &p.Pro, &p.DailyCap, &p.OutputLimit, &p.RPM)
	return p, err
}
func readWallet(ctx context.Context, db dbReader, uid int64, lock string) (Wallet, error) {
	w := Wallet{UID: uid}
	err := db.QueryRowContext(ctx, "SELECT available,held,used,blocked FROM ai_wallet WHERE uid=?"+lock, uid).Scan(&w.Available, &w.Held, &w.Used, &w.Blocked)
	if err == sql.ErrNoRows && lock == "" {
		err = nil
	}
	return w, err
}
func lockWallet(ctx context.Context, tx *sql.Tx, uid int64) (Wallet, error) {
	if _, err := tx.ExecContext(ctx, "INSERT INTO ai_wallet (uid) VALUES (?) ON DUPLICATE KEY UPDATE uid=uid", uid); err != nil {
		return Wallet{}, err
	}
	return readWallet(ctx, tx, uid, " FOR UPDATE")
}
func (s Store) balance(ctx context.Context, uid int64) (Balance, error) {
	p, err := readPolicy(ctx, s.db, "")
	if err != nil {
		return Balance{}, err
	}
	w, err := readWallet(ctx, s.db, uid, "")
	return Balance{Wallet: w, Enabled: p.Enabled, Pro: p.Pro}, err
}
func duplicate(err error) error {
	var m *mysql.MySQLError
	if errors.As(err, &m) && m.Number == 1062 {
		return fail(409, "duplicate", "该操作已经处理，请刷新后查看。")
	}
	return err
}

// 先锁定账号、再锁当日总量，所有预留、结算和人工处理保持相同顺序。
// 事务在发起上游请求之前结束，不占用数据库连接等待模型回复。
func (s Store) reserve(ctx context.Context, uid int64, id, model string, inputBound, maxOutput int64) (Receipt, error) {
	r := Receipt{UID: uid, ID: id, Model: model}
	err := s.transact(ctx, func(tx *sql.Tx) error {
		p, err := readPolicy(ctx, tx, " FOR SHARE")
		if err != nil {
			return err
		}
		if !p.Enabled {
			return fail(503, "disabled", "社区 AI 暂未开放。你可以使用自己的 API Key。")
		}
		if model != flash && !(model == pro && p.Pro) {
			return fail(400, "model_disabled", "当前模型未开放，请选择社区 DeepSeek Flash。")
		}
		w, err := lockWallet(ctx, tx, uid)
		if err != nil {
			return err
		}
		if w.Blocked {
			return blocked()
		}
		now := time.Now()
		day := dayOf(now)
		var count, active, repeated int
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM ai_request WHERE uid=? AND request_id=?)", uid, id).Scan(&repeated); err != nil {
			return err
		}
		if repeated != 0 {
			return fail(409, "duplicate", "请求编号已使用。请勿重复提交。")
		}
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(SUM(status='pending'),0) FROM ai_request WHERE uid=? AND created>=?", uid, now.Unix()-300).Scan(&count, &active); err != nil {
			return err
		}
		if active >= 2 {
			return fail(429, "concurrency", "已有两个请求正在处理，请稍后重试。")
		}
		if count >= p.RPM {
			if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM ai_request WHERE uid=? AND created>?", uid, now.Unix()-60).Scan(&count); err != nil {
				return err
			}
			if count >= p.RPM {
				return fail(429, "rate_limited", "当前账号请求过于频繁，请稍后重试。")
			}
		}
		if w.Available <= inputBound {
			return fail(402, "quota_exhausted", fmt.Sprintf("本次上下文至少需预留 %d Token，当前可用 %d。请缩短对话、领取额度或切换到自带 Key。", inputBound+1, w.Available))
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO ai_daily(day) VALUES (?) ON DUPLICATE KEY UPDATE day=day", day); err != nil {
			return err
		}
		var daily int64
		if err = tx.QueryRowContext(ctx, "SELECT used+held FROM ai_daily WHERE day=? FOR UPDATE", day).Scan(&daily); err != nil {
			return err
		}
		if daily+inputBound >= p.DailyCap {
			return fail(429, "daily_cap", "今日平台额度已达上限，请稍后重试或使用自带 Key。")
		}
		r.Output = min(p.OutputLimit, maxOutput, min(p.DailyCap-daily, w.Available)-inputBound)
		r.Reserved = inputBound + r.Output
		if _, err = tx.ExecContext(ctx, "INSERT INTO ai_request(uid,request_id,model,status,day,reserved,created) VALUES(?,?,?,'pending',?,?,?)", uid, id, model, day, r.Reserved, now.Unix()); err != nil {
			return duplicate(err)
		}
		if _, err = tx.ExecContext(ctx, "UPDATE ai_wallet SET available=available-?,held=held+? WHERE uid=?", r.Reserved, r.Reserved, uid); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "UPDATE ai_daily SET held=held+? WHERE day=?", r.Reserved, day)
		return err
	})
	return r, err
}

func blocked() error {
	return fail(403, "blocked", "该账号的社区 AI 权限已暂停，请联系社区管理员。")
}
func record(ctx context.Context, tx *sql.Tx, uid, actor, delta int64, ref, note string) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO ai_ledger(uid,delta,actor,ref,note,created) VALUES(?,?,?,?,?,?)", uid, delta, actor, ref, note, time.Now().Unix())
	return duplicate(err)
}

// 支持幂等重试。中途断流且供应商未提供 usage 时保留预留额，等待后台核对。
func (s Store) settle(ctx context.Context, r Receipt, u Usage, reason string) error {
	return s.transact(ctx, func(tx *sql.Tx) error { return settleTx(ctx, tx, r, u, reason, 0) })
}
func settleTx(ctx context.Context, tx *sql.Tx, r Receipt, u Usage, reason string, operator int64) error {
	if _, err := readWallet(ctx, tx, r.UID, " FOR UPDATE"); err != nil {
		return err
	}
	var day int
	var status, model string
	var hold int64
	err := tx.QueryRowContext(ctx, "SELECT day,status,reserved,model FROM ai_request WHERE uid=? AND request_id=? FOR UPDATE", r.UID, r.ID).Scan(&day, &status, &hold, &model)
	if err != nil {
		return err
	}
	if operator != 0 {
		if status != "review" || u.Total < 0 || u.Total > hold {
			return fail(409, "not_reviewable", "请求已处理或扣减数超过预留额度。")
		}
	} else if status != "pending" {
		return nil
	}
	final := "done"
	switch reason {
	case "rejected", "unreachable":
		final = "refunded"
	case "manual":
		final = "resolved"
	case "":
		if u.Total <= 0 || u.Total > hold || u.Input < 0 || u.Output < 0 || u.Input > u.Total || u.Output > u.Total || u.Total != u.Input+u.Output {
			reason = "invalid_usage"
			final = "review"
		}
	default:
		final = "review"
	}
	if final == "review" {
		_, err = tx.ExecContext(ctx, "UPDATE ai_request SET status='review',reason=?,input_tokens=?,output_tokens=? WHERE uid=? AND request_id=?", reason, max(int64(0), u.Input), max(int64(0), u.Output), r.UID, r.ID)
		return err
	}
	if final == "refunded" {
		u = Usage{}
	}
	if _, err = tx.ExecContext(ctx, "UPDATE ai_wallet SET available=available+?,held=held-?,used=used+? WHERE uid=?", hold-u.Total, hold, u.Total, r.UID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE ai_daily SET held=held-?,used=used+? WHERE day=?", hold, u.Total, day); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE ai_request SET status=?,reason=?,charged=?,input_tokens=IF(?='manual',input_tokens,?),output_tokens=IF(?='manual',output_tokens,?),settled=? WHERE uid=? AND request_id=?", final, reason, u.Total, reason, u.Input, reason, u.Output, time.Now().Unix(), r.UID, r.ID); err != nil {
		return err
	}
	note := fmt.Sprintf("%s · 输入 %d，输出 %d", model, u.Input, u.Output)
	if final == "resolved" {
		note = model + " · 人工核对"
	}
	if final == "refunded" {
		note = model + " · 请求失败，预留已退回"
	}
	return record(ctx, tx, r.UID, operator, -u.Total, "request:"+r.ID, note)
}
