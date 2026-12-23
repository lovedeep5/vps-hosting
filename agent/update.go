package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"time"
)

// errUpdated: the binary on disk was replaced; the process should end so systemd starts the new one.
var errUpdated = errors.New("updated")

// retryUpdateAfter: a failed update is not tried on every check-in.
const retryUpdateAfter = 10 * time.Minute

func fileHash(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// selfUpdate replaces this program with the one the control plane serves, when that is not the one running.
// The download must match the hash we were told, and must start (`--check`), before it takes the old one's place.
func (a *agent) selfUpdate(ctx context.Context, want string) error {
	exe := a.exe
	if exe == "" {
		p, err := os.Executable()
		if err != nil {
			return err
		}
		exe = p
	}
	own, err := fileHash(exe)
	if err != nil || own == want {
		return nil
	}
	if time.Since(a.updateFailedAt) < retryUpdateAfter && !a.updateFailedAt.IsZero() {
		return nil
	}
	fail := func(err error) error {
		a.updateFailedAt = time.Now()
		return fmt.Errorf("update: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.api+"/agent/binary", nil)
	if err != nil {
		return fail(err)
	}
	res, err := (&http.Client{Timeout: 5 * time.Minute}).Do(req)
	if err != nil {
		return fail(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fail(fmt.Errorf("status %d", res.StatusCode))
	}
	next := exe + ".new"
	f, err := os.OpenFile(next, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return fail(err)
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), res.Body)
	f.Close()
	if err != nil {
		os.Remove(next)
		return fail(err)
	}
	if got := hex.EncodeToString(h.Sum(nil)); got != want {
		os.Remove(next)
		return fail(fmt.Errorf("downloaded %s, expected %s", got[:12], want[:12]))
	}
	cctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if out, err := exec.CommandContext(cctx, next, "--check").CombinedOutput(); err != nil {
		os.Remove(next)
		return fail(fmt.Errorf("the new version does not start: %v %s", err, out))
	}
	if err := os.Rename(next, exe); err != nil {
		os.Remove(next)
		return fail(err)
	}
	return errUpdated
}
