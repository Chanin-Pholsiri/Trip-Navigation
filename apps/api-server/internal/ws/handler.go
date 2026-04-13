package ws

import (
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/Chanin0708/trip-navigation-platform/apps/api-server/internal/models"
	"github.com/gorilla/websocket"
)

const (
	writeWait      = 10 * time.Second
	pongWait       = 60 * time.Second
	pingPeriod     = (pongWait * 9) / 10
	maxMessageSize = 1024
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	// Allow all origins for local MVP development.
	CheckOrigin: func(r *http.Request) bool { return true },
}

// ServeWS upgrades an HTTP connection to WebSocket and wires it to the hub.
func ServeWS(hub *Hub, w http.ResponseWriter, r *http.Request) {
	userID := r.URL.Query().Get("userId")
	tripID := r.URL.Query().Get("tripId")

	if userID == "" || tripID == "" {
		http.Error(w, "userId and tripId are required", http.StatusBadRequest)
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("ws upgrade error: %v", err)
		return
	}

	c := &client{
		userID: userID,
		tripID: tripID,
		conn:   conn,
		send:   make(chan []byte, 256),
	}

	hub.Register(c)

	// Launch writer and reader pumps.
	go writePump(c)
	go readPump(hub, c)
}

// readPump reads incoming messages from the client and forwards them to the hub.
func readPump(hub *Hub, c *client) {
	defer hub.Unregister(c)

	c.conn.SetReadLimit(maxMessageSize)
	_ = c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	for {
		_, msg, err := c.conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err,
				websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("ws read error user=%s trip=%s: %v", c.userID, c.tripID, err)
			}
			break
		}

		var update models.LocationUpdate
		if err := json.Unmarshal(msg, &update); err != nil {
			log.Printf("ws unmarshal error: %v", err)
			continue
		}

		if update.Type != "location_update" {
			continue
		}

		// Enforce identity — prevent spoofing.
		update.UserID = c.userID
		update.TripID = c.tripID

		hub.HandleLocation(update)
	}
}

// writePump forwards outgoing messages from the hub to the client.
func writePump(c *client) {
	ticker := time.NewTicker(pingPeriod)
	defer func() {
		ticker.Stop()
		c.conn.Close()
	}()

	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				// Hub closed the channel.
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}

		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
