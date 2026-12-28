package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"math/big"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type Campaign struct {
	ID           int64  `json:"id"`
	Title        string `json:"title"`
	Kind         string `json:"kind"`
	Amount       int64  `json:"amount"`
	Slots        int    `json:"slots"`
	Starts       int64  `json:"starts"`
	Ends         int64  `json:"ends"`
	Status       string `json:"status"`
	Participants int    `json:"participants"`
	Winners      int    `json:"winners"`
	Joined       bool   `json:"joined"`
	Won          bool   `json:"won"`
}
type Action struct {
	Action    string   `json:"action"`
	Operation string   `json:"operation"`
	UID       int64    `json:"uid"`
	Delta     int64    `json:"delta"`
	Note      string   `json:"note"`
	Blocked   bool     `json:"blocked"`
	Policy    Policy   `json:"policy"`
	Campaign  Campaign `json:"campaign"`
	ID        int64    `json:"id"`
	RequestID string   `json:"requestId"`
	Charge    int64    `json:"charge"`
}

func validUID(uid int64) bool { return uid > 0 && uid <= 4294967295 }
func switchLabel(on bool) string {
	if on {
		return "已开启"
	}
	return "已关闭"
}
func (s Store) admin(ctx context.Context, actor int64, a Action) error {
	if !validUID(actor) || !validID(a.Operation) {
		return invalid()
	}
	a.Note = strings.TrimSpace(a.Note)
	if utf8.RuneCountInString(a.Note) > 140 {
		return invalid()
	}
	return s.transact(ctx, func(tx *sql.Tx) error {
		var details string
		var err error
		now := time.Now().Unix()
		switch a.Action {
		case "policy":
			p := a.Policy
			if p.DailyCap < 1 || p.DailyCap > 1_000_000_000_000 || p.RPM < 1 || p.RPM > 600 || p.OutputLimit < 64 || p.OutputLimit > 65536 {
				return invalid()
			}
			details = fmt.Sprintf("社区模型%s · Pro %s · 每日 %d · 输出 %d · 每分钟 %d", switchLabel(p.Enabled), switchLabel(p.Pro), p.DailyCap, p.OutputLimit, p.RPM)
			_, err = tx.ExecContext(ctx, "UPDATE ai_policy SET enabled=?, pro_enabled=?,daily_cap=?,output_limit=?,rpm=? WHERE id=1", p.Enabled, p.Pro, p.DailyCap, p.OutputLimit, p.RPM)
		case "adjust", "block":
			if !validUID(a.UID) || a.Note == "" {
				return invalid()
			}
			var w Wallet
			w, err = lockWallet(ctx, tx, a.UID)
			if err != nil {
				return err
			}
			if a.Action == "block" {
				details = fmt.Sprintf("UID %d · 社区 AI %s · %s", a.UID, switchLabel(!a.Blocked), a.Note)
				_, err = tx.ExecContext(ctx, "UPDATE ai_wallet SET blocked=? WHERE uid=?", a.Blocked, a.UID)
			} else {
				if a.Delta == 0 || a.Delta < -1_000_000_000 || a.Delta > 1_000_000_000 {
					return invalid()
				}
				if w.Available+a.Delta < 0 {
					return fail(409, "insufficient", "只能扣减可用额度，不能扣减预留中的额度。")
				}
				details = fmt.Sprintf("UID %d · 变动 %+d · %s", a.UID, a.Delta, a.Note)
				err = adjust(ctx, tx, a.UID, actor, a.Delta, fmt.Sprintf("adjust:%d:%s", actor, a.Operation), a.Note)
			}
		case "create":
			c := a.Campaign
			c.Title = strings.TrimSpace(c.Title)
			if c.Starts == 0 {
				c.Starts = now
			}
			if c.Title == "" || utf8.RuneCountInString(c.Title) > 70 || (c.Kind != "first" && c.Kind != "lottery") || c.Slots < 1 || c.Slots > 1000 || c.Amount < 1 || c.Amount > 100_000_000 || c.Starts < now-120 || c.Ends <= max(c.Starts, now) || c.Ends > now+366*86400 {
				return invalid()
			}
			result, e := tx.ExecContext(ctx, "INSERT INTO ai_campaign(title,kind,amount,slots,starts,ends) VALUES(?,?,?,?,?,?)", c.Title, c.Kind, c.Amount, c.Slots, c.Starts, c.Ends)
			if e != nil {
				return e
			}
			id, e := result.LastInsertId()
			if e != nil {
				return e
			}
			details = fmt.Sprintf("活动 #%d · %s · %d 人 × %d", id, c.Title, c.Slots, c.Amount)
		case "close":
			result, e := tx.ExecContext(ctx, "UPDATE ai_campaign SET status='closed' WHERE id=? AND status='open' AND (kind='first' OR participants=0)", a.ID)
			if e != nil {
				return e
			}
			n, e := result.RowsAffected()
			if e != nil {
				return e
			}
			if n != 1 {
				return fail(409, "cannot_close", "活动已结束或抽奖已有人报名，不能取消。")
			}
			details = fmt.Sprintf("提前结束活动 #%d", a.ID)
		case "resolve":
			if !validUID(a.UID) || !validID(a.RequestID) || a.Note == "" {
				return invalid()
			}
			details = fmt.Sprintf("UID %d · %s · 核定 %d · %s", a.UID, a.RequestID, a.Charge, a.Note)
			err = settleTx(ctx, tx, Receipt{UID: a.UID, ID: a.RequestID}, Usage{Total: a.Charge}, "manual", actor)
			if errors.Is(err, sql.ErrNoRows) {
				return invalid()
			}
		default:
			return invalid()
		}
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO ai_audit(actor,operation,action,details,created) VALUES(?,?,?,?,?)", actor, a.Operation, a.Action, details, now)
		return duplicate(err)
	})
}

func adjust(ctx context.Context, tx *sql.Tx, uid, actor, amount int64, ref, note string) error {
	if err := record(ctx, tx, uid, actor, amount, ref, note); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "UPDATE ai_wallet SET available=available+? WHERE uid=?", amount, uid)
	return err
}

func campaignLock(ctx context.Context, tx *sql.Tx, id int64) (Campaign, error) {
	var c Campaign
	err := tx.QueryRowContext(ctx, "SELECT id,title,kind,amount,slots,starts,ends,status,participants,winners FROM ai_campaign WHERE id=? FOR UPDATE", id).
		Scan(&c.ID, &c.Title, &c.Kind, &c.Amount, &c.Slots, &c.Starts, &c.Ends, &c.Status, &c.Participants, &c.Winners)
	if errors.Is(err, sql.ErrNoRows) {
		err = fail(404, "not_found", "活动不存在。")
	}
	return c, err
}
func award(ctx context.Context, tx *sql.Tx, uid int64, c Campaign) error {
	return adjust(ctx, tx, uid, 0, c.Amount, "campaign:"+strconv.FormatInt(c.ID, 10), "活动 · "+c.Title)
}
func (s Store) join(ctx context.Context, uid, id int64) error {
	if !validUID(uid) || id <= 0 {
		return invalid()
	}
	return s.transact(ctx, func(tx *sql.Tx) error {
		c, err := campaignLock(ctx, tx, id)
		if err != nil {
			return err
		}
		now := time.Now().Unix()
		if now < c.Starts || now >= c.Ends || c.Status != "open" || c.Winners >= c.Slots {
			return fail(409, "closed", "活动暂未开始、已结束或名额已满。")
		}
		w, err := lockWallet(ctx, tx, uid)
		if err != nil {
			return err
		}
		if w.Blocked {
			return blocked()
		}
		first := c.Kind == "first"
		if _, err = tx.ExecContext(ctx, "INSERT INTO ai_entry(campaign,uid,joined,won) VALUES(?,?,?,?)", id, uid, now, first); err != nil {
			return duplicate(err)
		}
		if first {
			if err = award(ctx, tx, uid, c); err != nil {
				return err
			}
			c.Winners++
			if c.Winners == c.Slots {
				c.Status = "finished"
			}
		}
		_, err = tx.ExecContext(ctx, "UPDATE ai_campaign SET participants=participants+1, winners=?, status=? WHERE id=?", c.Winners, c.Status, id)
		return err
	})
}

// 在活动行锁内抽取不重复的 UID。结果、用户流水和活动状态在同一个事务提交。
func (s Store) finishCampaign(ctx context.Context, id int64, now int64) error {
	return s.transact(ctx, func(tx *sql.Tx) error {
		c, err := campaignLock(ctx, tx, id)
		if err != nil {
			return err
		}
		if c.Status != "open" || now < c.Ends {
			return nil
		}
		if c.Kind == "lottery" {
			rows, err := tx.QueryContext(ctx, "SELECT e.uid FROM ai_entry e JOIN ai_wallet w ON e.uid=w.uid WHERE e.campaign=? AND w.blocked=0", id)
			if err != nil {
				return err
			}
			defer rows.Close()
			// 蓄水池抽样，内存只与名额有关。
			winners := make([]int64, 0, c.Slots)
			seen := int64(0)
			for rows.Next() {
				var uid int64
				if err = rows.Scan(&uid); err != nil {
					return err
				}
				seen++
				if len(winners) < c.Slots {
					winners = append(winners, uid)
					continue
				}
				index, e := rand.Int(rand.Reader, big.NewInt(seen))
				if e != nil {
					return e
				}
				if index.Int64() < int64(c.Slots) {
					winners[index.Int64()] = uid
				}
			}
			if err = rows.Err(); err != nil {
				return err
			}
			slices.Sort(winners)
			for _, uid := range winners {
				w, e := readWallet(ctx, tx, uid, " FOR UPDATE")
				if e != nil {
					return e
				}
				if w.Blocked {
					continue
				}
				if e = award(ctx, tx, uid, c); e != nil {
					return e
				}
				if _, e = tx.ExecContext(ctx, "UPDATE ai_entry SET won=1 WHERE campaign=? AND uid=?", id, uid); e != nil {
					return e
				}
				c.Winners++
			}
		}
		_, err = tx.ExecContext(ctx, "UPDATE ai_campaign SET winners=?,status='finished' WHERE id=?", c.Winners, id)
		return err
	})
}
func (s Store) maintain(ctx context.Context) error {
	now := time.Now().Unix()
	if _, err := s.db.ExecContext(ctx, "UPDATE ai_request SET status='review',reason='timeout' WHERE status='pending' AND created<?", now-600); err != nil {
		return err
	}
	rows, err := s.db.QueryContext(ctx, "SELECT id FROM ai_campaign WHERE ends<=? AND status='open' ORDER BY ends LIMIT 20", now)
	if err != nil {
		return err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			return err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		if err = s.finishCampaign(ctx, id, now); err != nil {
			return err
		}
	}
	return nil
}
