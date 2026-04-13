package main

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/Chanin0708/trip-navigation-platform/apps/api-server/internal/ws"
	"github.com/rs/cors"
)

func main() {
	hub := ws.NewHub()
	go hub.Run()

	mux := http.NewServeMux()

	// Health check
	mux.HandleFunc("/api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})

	// WebSocket endpoint: GET /ws?userId=u1&tripId=trip1
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		ws.ServeWS(hub, w, r)
	})

	// CORS middleware — allow the Next.js dev server (port 3000).
	handler := cors.New(cors.Options{
		AllowedOrigins:   []string{"http://localhost:3000", "http://localhost:3001"},
		AllowedMethods:   []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders:   []string{"Content-Type"},
		AllowCredentials: true,
	}).Handler(mux)

	fmt.Println("api-server listening on :8080")
	fmt.Println("  GET /api/v1/health")
	fmt.Println("  GET /ws?userId=<id>&tripId=<id>")

	if err := http.ListenAndServe(":8080", handler); err != nil {
		panic(err)
	}
}
