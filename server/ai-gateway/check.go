package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// 只检查连接和模型权限，不提交对话，不输出密钥、论坛响应正文或用户资料。
func (g *Service) check() error {
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	if err := checkDatabase(ctx, g.store.db); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, "POST", g.forumURL, strings.NewReader(`{"action":"status"}`))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := g.forum.Do(req)
	if err != nil {
		return errors.New("无法通过 HTTPS 访问论坛，请检查证书与站点域名")
	}
	defer res.Body.Close()
	var health struct {
		OK      bool   `json:"ok"`
		Service string `json:"service"`
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&health) != nil || !health.OK || health.Service != "ycideai" {
		return fmt.Errorf("论坛检查失败 (HTTP %d)，请先启用 ycide、ycideai 和 Redis，并检查代理规则", res.StatusCode)
	}
	fmt.Println("Discuz 与 Redis 正常")
	req, err = http.NewRequestWithContext(ctx, "GET", strings.TrimSuffix(g.deepseekURL, "/chat/completions")+"/models", nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+g.key)
	res, err = g.provider.Do(req)
	if err != nil {
		return errors.New("无法连接 api.deepseek.com，请检查服务器出站 HTTPS")
	}
	defer res.Body.Close()
	var models struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&models) != nil {
		return fmt.Errorf("DeepSeek 模型列表检查失败 (HTTP %d)，请核对 API Key 和服务状态", res.StatusCode)
	}
	for _, m := range models.Data {
		if m.ID == flash {
			fmt.Println("DeepSeek Flash 已列入可访问模型")
			return nil
		}
	}
	return errors.New("DeepSeek 当前未列出 " + flash + "，请检查模型权限和服务版本")
}
