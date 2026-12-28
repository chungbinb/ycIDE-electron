package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net"
	"os"
	"path"
	"strings"
	"syscall"
	"time"

	"github.com/go-sql-driver/mysql"
)

// 空值兼容 1.0.0 的 TCP 配置。一旦选择套接字，连接失败也不尝试另一个实例。
func mysqlConfig(user, password, name, socket string) (*mysql.Config, error) {
	cfg := mysql.NewConfig()
	cfg.User, cfg.Passwd, cfg.DBName = user, password, name
	cfg.Net, cfg.Addr = "tcp", "127.0.0.1:3306"
	if socket != "" {
		if !path.IsAbs(socket) || socket == "/" || path.Clean(socket) != socket || path.Base(socket) == "mysqlx.sock" ||
			strings.ContainsAny(socket, "\x00\r\n") || len(socket) > 107 {
			return nil, errors.New("invalid mysql socket")
		}
		cfg.Net, cfg.Addr = "unix", socket
	}
	// Config.Params 会被驱动当作 SET 系统变量，字符集需要用专门的连接选项。
	if err := cfg.Apply(mysql.Charset("utf8mb4", "")); err != nil {
		return nil, err
	}
	cfg.Timeout = 5 * time.Second
	cfg.ReadTimeout = 12 * time.Second
	cfg.WriteTimeout = 8 * time.Second
	return cfg, nil
}

func openDatabase(user, password, name, socket string) (*sql.DB, error) {
	cfg, err := mysqlConfig(user, password, name, socket)
	if err != nil {
		return nil, err
	}
	connector, err := mysql.NewConnector(cfg)
	if err != nil {
		return nil, err
	}
	db := sql.OpenDB(connector)
	db.SetMaxOpenConns(24)
	db.SetMaxIdleConns(8)
	db.SetConnMaxLifetime(15 * time.Minute)
	return db, nil
}

func checkDatabase(ctx context.Context, db *sql.DB) error {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		return databaseProblem(err)
	}
	fmt.Println("MySQL 连接正常")
	return nil
}

// 单文件绑定挂载指向原 inode。mysqld 重启并重建文件后需要 systemd 重新建立挂载。
func needsSocketRebind(socket string, err error) bool {
	var op *net.OpError
	return socket == "/run/ycide-ai/mysql.sock" && errors.As(err, &op) && op.Net == "unix" &&
		(errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, os.ErrNotExist))
}

// 不把原始错误、DSN 或口令输出到终端和 journal。
func databaseProblem(err error) error {
	var m *mysql.MySQLError
	if errors.As(err, &m) {
		switch m.Number {
		case 1045, 1698:
			return fmt.Errorf("MySQL %d 认证失败，请核对 ycide_ai@localhost 的账号、密码和认证方式", m.Number)
		case 1044, 1142, 1143:
			return fmt.Errorf("MySQL %d 权限不足，请确认 ycide_ai 对自己的数据库有建表和读写权限", m.Number)
		case 1049:
			return errors.New("MySQL 1049 数据库不存在，请在宝塔创建 ycide_ai")
		default:
			return fmt.Errorf("MySQL 返回错误 %d，请检查数据库服务日志", m.Number)
		}
	}
	var op *net.OpError
	switch {
	case errors.Is(err, os.ErrNotExist):
		return errors.New("MySQL 套接字不存在，请确认 mysqld 已启动并检查套接字路径和服务挂载")
	case errors.Is(err, os.ErrPermission):
		return errors.New("无法访问 MySQL 套接字，请检查服务用户对套接字和父目录的权限")
	case errors.Is(err, context.DeadlineExceeded), os.IsTimeout(err):
		return errors.New("MySQL 本机连接超时，请检查数据库服务状态")
	case errors.As(err, &op):
		if op.Net == "unix" {
			return errors.New("MySQL 本机套接字连接失败，请检查 mysqld 状态，套接字重建后请重启 ycide-ai")
		}
		if errors.Is(err, syscall.ECONNREFUSED) {
			return errors.New("MySQL 拒绝本机 TCP 连接，请确认是否仅启用了 Unix 套接字")
		}
		return errors.New("MySQL 本机网络连接失败，请检查监听地址和服务状态")
	default:
		return fmt.Errorf("MySQL 连接或初始化失败 (%T)，请检查数据库日志", err)
	}
}
