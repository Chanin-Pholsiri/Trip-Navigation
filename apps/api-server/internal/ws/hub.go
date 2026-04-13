package ws

import (
	"encoding/json"
	"sync"

	"github.com/Chanin0708/trip-navigation-platform/apps/api-server/internal/models"
	"github.com/gorilla/websocket"
)

// client represents a single WebSocket connection with its identity.
type client struct {
	userID string
	tripID string
	conn   *websocket.Conn
	send   chan []byte
}

// Hub manages all active connections and the in-memory location store.
type Hub struct {
	mu sync.RWMutex

	// tripID → []*client
	trips map[string][]*client

	// tripID → userID → UserLocation
	locations map[string]map[string]models.UserLocation

	register   chan *client
	unregister chan *client
	broadcast  chan broadcastReq
}

type broadcastReq struct {
	tripID  string
	payload []byte
}

// NewHub creates and returns a ready-to-use Hub.
func NewHub() *Hub {
	return &Hub{
		trips:      make(map[string][]*client),
		locations:  make(map[string]map[string]models.UserLocation),
		register:   make(chan *client, 64),
		unregister: make(chan *client, 64),
		broadcast:  make(chan broadcastReq, 256),
	}
}

// Run is the main event loop; call it in a goroutine.
func (h *Hub) Run() {
	for {
		select {
		case c := <-h.register:
			h.addClient(c)

		case c := <-h.unregister:
			h.removeClient(c)

		case req := <-h.broadcast:
			h.sendToTrip(req.tripID, req.payload)
		}
	}
}

// HandleLocation stores the latest location and triggers a broadcast.
func (h *Hub) HandleLocation(update models.LocationUpdate) {
	h.mu.Lock()
	if _, ok := h.locations[update.TripID]; !ok {
		h.locations[update.TripID] = make(map[string]models.UserLocation)
	}
	h.locations[update.TripID][update.UserID] = models.UserLocation{
		UserID:        update.UserID,
		Lat:           update.Lat,
		Lng:           update.Lng,
		ShareLocation: update.ShareLocation,
	}

	// Collect only users who opted in to sharing.
	users := make([]models.UserLocation, 0)
	for _, loc := range h.locations[update.TripID] {
		if loc.ShareLocation {
			users = append(users, loc)
		}
	}
	h.mu.Unlock()

	msg := models.LocationBroadcast{
		Type:   "location_broadcast",
		TripID: update.TripID,
		Users:  users,
	}
	payload, err := json.Marshal(msg)
	if err != nil {
		return
	}

	h.broadcast <- broadcastReq{tripID: update.TripID, payload: payload}
}

// Register exposes the register channel so the handler can enqueue clients.
func (h *Hub) Register(c *client) { h.register <- c }

// Unregister exposes the unregister channel so the handler can remove clients.
func (h *Hub) Unregister(c *client) { h.unregister <- c }

// — private helpers --------------------------------------------------------

func (h *Hub) addClient(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.trips[c.tripID] = append(h.trips[c.tripID], c)
}

func (h *Hub) removeClient(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()

	list := h.trips[c.tripID]
	for i, existing := range list {
		if existing == c {
			h.trips[c.tripID] = append(list[:i], list[i+1:]...)
			break
		}
	}

	// Clean up location entry for this user.
	if tripLocs, ok := h.locations[c.tripID]; ok {
		delete(tripLocs, c.userID)
	}

	close(c.send)
	c.conn.Close()
}

func (h *Hub) sendToTrip(tripID string, payload []byte) {
	h.mu.RLock()
	clients := make([]*client, len(h.trips[tripID]))
	copy(clients, h.trips[tripID])
	h.mu.RUnlock()

	for _, c := range clients {
		select {
		case c.send <- payload:
		default:
			// Slow client — drop the message rather than blocking.
		}
	}
}
