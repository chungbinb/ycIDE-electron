package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
)

func TestMySQLTransport(t *testing.T) {
	for _, tc := range []struct{ socket, network, address string }{
		{"", "tcp", "127.0.0.1:3306"},
		{"/tmp/mysql.sock", "unix", "/tmp/mysql.sock"},
		{"/run/ycide-ai/mysql.sock", "unix", "/run/ycide-ai/mysql.sock"},
		{"/run/mysqld/mysqld.sock", "unix", "/run/mysqld/mysqld.sock"},
	} {
		cfg, err := mysqlConfig("ycide_ai", "test@pass:/?#", "ycide_ai", tc.socket)
		if err != nil || cfg.Net != tc.network || cfg.Addr != tc.address ||
			cfg.User != "ycide_ai" || cfg.DBName != "ycide_ai" || cfg.Passwd != "test@pass:/?#" {
			t.Errorf("unexpected connection settings for %q: %v", tc.socket, err)
		}
	}
	for _, bad := range []string{"localhost", "127.0.0.1:3306", "/", "../mysql.sock", "/tmp/mysqlx.sock", "/a/../b", "/tmp/\n", "/bad\x00socket", "/" + strings.Repeat("x", 107)} {
		if _, err := openDatabase("user", "secret", "name", bad); err == nil {
			t.Errorf("accepted invalid socket %q", bad)
		}
	}
}

func TestOnlyRebindStaleMount(t *testing.T) {
	const mount = "/run/ycide-ai/mysql.sock"
	stale := &net.OpError{Net: "unix", Err: syscall.ECONNREFUSED}
	if !needsSocketRebind(mount, fmt.Errorf("wrapped: %w", stale)) ||
		!needsSocketRebind(mount, &net.OpError{Net: "unix", Err: os.ErrNotExist}) {
		t.Fatal("stale socket should trigger remount")
	}
	if needsSocketRebind("/tmp/mysql.sock", stale) ||
		needsSocketRebind(mount, &net.OpError{Net: "tcp", Err: syscall.ECONNREFUSED}) ||
		needsSocketRebind(mount, &net.OpError{Net: "unix", Err: os.ErrPermission}) ||
		needsSocketRebind(mount, &mysql.MySQLError{Number: 1045}) {
		t.Fatal("unrelated connection failure should not trigger remount")
	}
}

func TestDatabaseDiagnostics(t *testing.T) {
	for _, tc := range []struct {
		err  error
		want string
	}{
		{&mysql.MySQLError{Number: 1045, Message: "secret"}, "1045 认证失败"},
		{&mysql.MySQLError{Number: 1044, Message: "secret"}, "1044 权限不足"},
		{&mysql.MySQLError{Number: 1049, Message: "secret"}, "1049 数据库不存在"},
		{&mysql.MySQLError{Number: 9999, Message: "secret"}, "9999"},
		{&net.OpError{Net: "unix", Err: os.ErrPermission}, "权限"},
		{&net.OpError{Net: "unix", Err: os.ErrNotExist}, "不存在"},
		{&net.OpError{Net: "unix", Err: syscall.ECONNREFUSED}, "套接字连接失败"},
		{&net.OpError{Net: "tcp", Err: syscall.ECONNREFUSED}, "TCP"},
		{context.DeadlineExceeded, "超时"},
		{errors.New("secret"), "初始化失败"},
	} {
		got := databaseProblem(fmt.Errorf("secret: %w", tc.err)).Error()
		if strings.Contains(got, "secret") || !strings.Contains(got, tc.want) {
			t.Errorf("expected sanitized %s error", tc.want)
		}
	}
}

// 用真实 Unix 套接字连接测试 MySQL。Windows 上的 mysqld 仅在测试端口监听，
// 桥接只搬运协议字节，连接、认证、查询和账户操作均使用网关自身的驱动。
func TestUnixMySQL(t *testing.T) {
	s := testStore(t)
	var name string
	if err := s.db.QueryRow("SELECT DATABASE()").Scan(&name); err != nil {
		t.Fatal(err)
	}
	dir, err := os.MkdirTemp(".", ".mysql-test-")
	if err != nil {
		t.Fatal(err)
	}
	defer os.Remove(dir)
	absolute, err := filepath.Abs(dir)
	if err != nil {
		t.Fatal(err)
	}
	socket := filepath.ToSlash(strings.TrimPrefix(absolute, filepath.VolumeName(absolute))) + "/mysql.sock"
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	go func() {
		for {
			client, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer client.Close()
				upstream, err := net.DialTimeout("tcp", "127.0.0.1:46407", 3*time.Second)
				if err != nil {
					return
				}
				defer upstream.Close()
				go io.Copy(upstream, client)
				io.Copy(client, upstream)
			}()
		}
	}()
	db, err := openDatabase("root", os.Getenv("YCIDE_TEST_MYSQL_PASSWORD"), name, socket)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := checkDatabase(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	var clientCharset, result, currentDB string
	if err := db.QueryRow("SELECT @@character_set_client, ?, DATABASE()", "社区🎁").Scan(&clientCharset, &result, &currentDB); err != nil {
		t.Fatal(err)
	}
	if clientCharset != "utf8mb4" || result != "社区🎁" || currentDB != name {
		t.Fatal("wrong database or character set")
	}
	local := Store{db}
	if err := local.init(t.Context()); err != nil {
		t.Fatal(err)
	}
	walletCheck(t, local, 101, 0, 0, 0)
	if err := listener.Close(); err != nil {
		t.Fatal(err)
	}
	db.SetMaxIdleConns(0)
	if err := checkDatabase(t.Context(), db); err == nil {
		t.Fatal("disconnected socket must fail without TCP fallback")
	}
}
