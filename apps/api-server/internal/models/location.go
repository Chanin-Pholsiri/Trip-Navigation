package models

// LocationUpdate is the message sent by a client to share their position.
type LocationUpdate struct {
	Type          string  `json:"type"`
	UserID        string  `json:"userId"`
	TripID        string  `json:"tripId"`
	Lat           float64 `json:"lat"`
	Lng           float64 `json:"lng"`
	ShareLocation bool    `json:"shareLocation"`
}

// UserLocation is the location record stored for a single user.
type UserLocation struct {
	UserID        string  `json:"userId"`
	Lat           float64 `json:"lat"`
	Lng           float64 `json:"lng"`
	ShareLocation bool    `json:"shareLocation"`
}

// LocationBroadcast is sent from the server to every client in the trip.
type LocationBroadcast struct {
	Type   string         `json:"type"`
	TripID string         `json:"tripId"`
	Users  []UserLocation `json:"users"`
}
