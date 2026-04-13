package main

import (
	"fmt"
	"time"
)

func main() {
	fmt.Println("realtime-worker started")
	for {
		fmt.Println("worker heartbeat...")
		time.Sleep(10 * time.Second)
	}
}