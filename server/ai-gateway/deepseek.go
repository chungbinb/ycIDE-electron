package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"net/http/httptrace"
	"strings"
	"sync/atomic"
	"time"
)

type completion struct {
	Model         string            `json:"model"`
	Messages      []map[string]any  `json:"messages"`
	Tools         []map[string]any  `json:"tools,omitempty"`
	ToolChoice    string            `json:"tool_choice,omitempty"`
	Stream        bool              `json:"stream"`
	StreamOptions map[string]bool   `json:"stream_options,omitempty"`
	MaxTokens     int64             `json:"max_tokens"`
	Temperature   *float64          `json:"temperature,omitempty"`
	Thinking      map[string]string `json:"thinking"`
}

// 不透传供应商地址、外部文件、联网工具或客户端计量参数。只接收内联图片和本地函数。
func (c *completion) prepare() (int64, error) {
	if (c.Model != flash && c.Model != pro) || len(c.Messages) == 0 || len(c.Messages) > 512 || len(c.Tools) > 128 || c.MaxTokens < 0 {
		return 0, invalid()
	}
	if c.ToolChoice != "" && c.ToolChoice != "auto" && c.ToolChoice != "none" {
		return 0, invalid()
	}
	if c.MaxTokens == 0 {
		c.MaxTokens = 65536
	}
	if c.Stream {
		c.StreamOptions = map[string]bool{"include_usage": true}
	} else {
		c.StreamOptions = nil
	}
	c.Thinking = map[string]string{"type": "disabled"}
	images, encoded := 0, 0
	for _, msg := range c.Messages {
		role, _ := msg["role"].(string)
		if role != "user" && role != "system" && role != "assistant" && role != "tool" {
			return 0, invalid()
		}
		for k := range msg {
			if k != "content" && k != "role" && k != "name" && k != "tool_calls" && k != "tool_call_id" {
				delete(msg, k)
			}
		}
		switch value := msg["content"].(type) {
		case string:
		case nil:
			if role != "assistant" || msg["tool_calls"] == nil {
				return 0, invalid()
			}
		case []any:
			if len(value) == 0 || len(value) > 128 {
				return 0, invalid()
			}
			for _, rawPart := range value {
				part, ok := rawPart.(map[string]any)
				if !ok {
					return 0, invalid()
				}
				if part["type"] == "text" {
					if _, ok := part["text"].(string); !ok || len(part) != 2 {
						return 0, invalid()
					}
					continue
				}
				if part["type"] != "image_url" || c.Model != flash || role != "user" || len(part) != 2 {
					return 0, fail(400, "image_unsupported", "社区图片请求请使用 DeepSeek Flash，并直接粘贴图片。")
				}
				image, ok := part["image_url"].(map[string]any)
				url, _ := image["url"].(string)
				typ, data, found := strings.Cut(url, ",")
				if !ok || !found || data == "" || strings.ContainsAny(data, "\r\n") || !(typ == "data:image/png;base64" || typ == "data:image/jpeg;base64" || typ == "data:image/webp;base64" || typ == "data:image/gif;base64") {
					return 0, invalid()
				}
				if _, err := base64.StdEncoding.DecodeString(data); err != nil {
					return 0, invalid()
				}
				part["image_url"] = map[string]string{"url": url}
				images++
				encoded += len(data)
				if images > 8 {
					return 0, fail(400, "too_many_images", "社区模式单次最多支持 8 张图片。")
				}
			}
		default:
			return 0, invalid()
		}
	}
	for _, t := range c.Tools {
		f, ok := t["function"].(map[string]any)
		if !ok || t["type"] != "function" || len(t) != 2 {
			return 0, invalid()
		}
		if name, ok := f["name"].(string); !ok || name == "" {
			return 0, invalid()
		}
	}
	// 用 UTF-8 字节、消息封装及图片上限保守预留，最终计量只认上游 usage。
	wire, err := json.Marshal(c)
	if err != nil {
		return 0, invalid()
	}
	bound := int64(len(wire) - encoded + images*1152 + len(c.Messages)*32 + len(c.Tools)*64 + 128)
	if bound > 800000 {
		return 0, fail(413, "context_limit", "本次上下文过长，请精简内容或新建会话。")
	}
	return bound, nil
}

type packet struct {
	Usage   *Usage            `json:"usage"`
	Error   json.RawMessage   `json:"error"`
	Choices []json.RawMessage `json:"choices"`
}

func (g *Service) chat(w http.ResponseWriter, r *http.Request, id Identity) error {
	select {
	case g.slots <- struct{}{}:
		defer func() { <-g.slots }()
	default:
		return fail(503, "busy", "社区 AI 当前繁忙，请稍后再试。")
	}
	var body completion
	if err := decode(w, r, 8<<20, &body); err != nil {
		return err
	}
	cost, err := body.prepare()
	if err != nil {
		return err
	}
	key := r.Header.Get("X-Request-ID")
	if key == "" {
		key = newID()
	}
	if !validID(key) {
		return invalid()
	}
	receipt, err := g.store.reserve(r.Context(), id.UID, key, body.Model, cost, body.MaxTokens)
	if err != nil {
		return err
	}
	w.Header().Set("X-Request-ID", key)
	body.MaxTokens = receipt.Output
	// 客户端关闭连接后仍收完上游账单。网络异常、超时和进程重启均不盲目退回已产生用量的请求。
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 4*time.Minute)
	defer cancel()
	var sent atomic.Bool
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{WroteHeaders: func() { sent.Store(true) }})
	payload, _ := json.Marshal(body)
	outgoing, err := http.NewRequestWithContext(ctx, http.MethodPost, g.deepseekURL, bytes.NewReader(payload))
	if err != nil || r.Context().Err() != nil {
		return g.finish(receipt, Usage{}, "unreachable")
	}
	outgoing.Header.Set("Content-Type", "application/json")
	outgoing.Header.Set("Authorization", "Bearer "+g.key)
	resp, err := g.provider.Do(outgoing)
	if err != nil {
		reason := "unreachable"
		if sent.Load() {
			reason = "interrupted"
		}
		return g.finish(receipt, Usage{}, reason)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		log.Printf("provider status=%d request=%s", resp.StatusCode, key)
		return g.finish(receipt, Usage{}, "rejected")
	}
	media, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if body.Stream && media == "text/event-stream" {
		g.stream(w, resp.Body, receipt)
		return nil
	}
	if body.Stream || media != "application/json" {
		return g.finish(receipt, Usage{}, "invalid_response")
	}
	const maxReply = 16 << 20
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxReply+1))
	var p packet
	if err != nil || len(data) > maxReply || json.Unmarshal(data, &p) != nil || p.Usage == nil || len(p.Choices) == 0 || hasError(p) {
		return g.finish(receipt, Usage{}, "invalid_response")
	}
	if err = g.finish(receipt, *p.Usage, ""); err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(data)
	return nil
}
func hasError(p packet) bool { return len(p.Error) > 0 && string(p.Error) != "null" }

func (g *Service) finish(r Receipt, u Usage, reason string) error {
	if reason == "" && (u.Total < 1 || u.Total > r.Reserved || u.Input < 0 || u.Output < 0 || u.Input > u.Total || u.Output > u.Total || u.Input+u.Output != u.Total) {
		reason = "invalid_usage"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var err error
	for i := 0; i < 3; i++ {
		if err = g.store.settle(ctx, r, u, reason); err == nil {
			break
		}
		if ctx.Err() != nil {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if err != nil {
		logFault("settlement "+r.ID, err)
		reason = "database"
	}
	if reason == "rejected" || reason == "unreachable" {
		return fail(502, "provider_unavailable", "DeepSeek 请求失败，本次预留已退回。请求号 "+r.ID)
	}
	if reason != "" {
		return fail(502, "pending_review", "用量暂时无法确认，预留额度待核对。请求号 "+r.ID)
	}
	return nil
}

// DeepSeek 将 usage 附在最后一个内容块上，也兼容单独的 usage 块。
// 结算完成后才发送 [DONE]，使紧随其后的余额查询读到最新值。
func (g *Service) stream(w http.ResponseWriter, body io.Reader, r Receipt) {
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(200)
	controller := http.NewResponseController(w)
	connected := true
	emit := func(line string) {
		if !connected {
			return
		}
		_, err := io.WriteString(w, "data: "+line+"\n\n")
		if err != nil || controller.Flush() != nil {
			connected = false
		}
	}
	scan := bufio.NewScanner(io.LimitReader(body, 32<<20))
	scan.Buffer(make([]byte, 32*1024), 2<<20)
	var bill *Usage
	done := false
	for scan.Scan() {
		line := strings.TrimSpace(scan.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			done = true
			break
		}
		var p packet
		if json.Unmarshal([]byte(data), &p) != nil || hasError(p) {
			break
		}
		if p.Usage != nil {
			bill = p.Usage
		}
		emit(data)
	}
	var err error
	if bill != nil {
		err = g.finish(r, *bill, "")
		if err == nil && !done {
			err = fail(502, "interrupted", "上游响应中断，已按返回的实际用量结算。")
		}
	} else {
		err = g.finish(r, Usage{}, "missing_usage")
	}
	if err != nil {
		var p *problem
		if !errors.As(err, &p) {
			p = &problem{502, "interrupted", "请求中断，请检查额度记录。"}
		}
		event, _ := json.Marshal(map[string]any{"error": map[string]string{"code": p.Code, "message": p.Message}})
		emit(string(event))
	}
	emit("[DONE]")
}
