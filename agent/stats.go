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
	CPUPercent        int `json:"cpuPercent"`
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

// cpuTimes reads the first line of /proc/stat: busy and total jiffies.
func cpuTimes(stat string) (busy, total uint64) {
	line, _, _ := strings.Cut(stat, "\n")
	f := strings.Fields(line)
	if len(f) < 5 || f[0] != "cpu" {
		return 0, 0
	}
	for n, v := range f[1:] {
		x, _ := strconv.ParseUint(v, 10, 64)
		total += x
		if n == 3 || n == 4 { // idle, iowait
			continue
		}
		busy += x
	}
	return busy, total
}

var lastBusy, lastTotal uint64

// cpuPercent is the load since the last time it was asked.
func cpuPercent() int {
	b, err := os.ReadFile("/proc/stat")
	if err != nil {
		return 0
	}
	busy, total := cpuTimes(string(b))
	pb, pt := lastBusy, lastTotal
	lastBusy, lastTotal = busy, total
	if pt == 0 || total <= pt {
		return 0
	}
	p := int((busy - pb) * 100 / (total - pt))
	if p > 100 {
		p = 100
	}
	return p
}

func readStats() Stats {
	var s Stats
	s.CPUPercent = cpuPercent()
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
