package main

import (
	"bufio"
	"os"
	"strconv"
	"strings"
	"syscall"
)

// Stats is how the server is doing.
type Stats struct {
	MemoryTotalMb     int `json:"memoryTotalMb"`
	MemoryAvailableMb int `json:"memoryAvailableMb"`
	SwapUsedMb        int `json:"swapUsedMb"`
	DiskTotalGb       int `json:"diskTotalGb"`
	DiskFreeGb        int `json:"diskFreeGb"`
}

// memory turns /proc/meminfo into megabytes.
func memory(meminfo string) (total, available, swapUsed int) {
	kb := map[string]int{}
	lines := bufio.NewScanner(strings.NewReader(meminfo))
	for lines.Scan() {
		f := strings.Fields(lines.Text())
		if len(f) >= 2 {
			kb[strings.TrimSuffix(f[0], ":")], _ = strconv.Atoi(f[1])
		}
	}
	return kb["MemTotal"] / 1024, kb["MemAvailable"] / 1024, (kb["SwapTotal"] - kb["SwapFree"]) / 1024
}

func readStats() Stats {
	var s Stats
	if b, err := os.ReadFile("/proc/meminfo"); err == nil {
		s.MemoryTotalMb, s.MemoryAvailableMb, s.SwapUsedMb = memory(string(b))
	}
	var fs syscall.Statfs_t
	if err := syscall.Statfs("/", &fs); err == nil {
		s.DiskTotalGb = int(fs.Blocks * uint64(fs.Bsize) >> 30)
		s.DiskFreeGb = int(fs.Bavail * uint64(fs.Bsize) >> 30)
	}
	return s
}
