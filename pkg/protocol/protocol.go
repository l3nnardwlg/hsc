package protocol

// Version identifies the Brain Sync WebSocket protocol revision.
const Version = "hsci-brainsync/0.2"

// ClientFrame represents an inbound WebSocket message sent by an HSC Client, Agent, or Console.
type ClientFrame struct {
	Type          string   `json:"type"` // handshake, subscribe, unsubscribe, heartbeat, catchup, agent.register, agent.activity
	RequestID     string   `json:"requestId,omitempty"`
	Protocol      string   `json:"protocol,omitempty"`
	ClientToken   string   `json:"clientToken,omitempty"`
	ClientName    string   `json:"clientName,omitempty"`
	ClientKind    string   `json:"clientKind,omitempty"`
	OS            string   `json:"os,omitempty"`
	Arch          string   `json:"arch,omitempty"`
	ClientVersion string   `json:"clientVersion,omitempty"`
	HouseAlias    string   `json:"houseAlias,omitempty"`
	StackAlias    string   `json:"stackAlias,omitempty"`
	SinceSeq      int64    `json:"sinceSeq,omitempty"`
	AgentID       string   `json:"agentId,omitempty"`
	AgentName     string   `json:"agentName,omitempty"`
	RuntimeRole   string   `json:"runtimeRole,omitempty"`
	Provider      string   `json:"provider,omitempty"`
	Model         string   `json:"model,omitempty"`
	Subscriptions []string `json:"subscriptions,omitempty"`
}

// ServerFrame represents an outbound WebSocket message published by the Brain Sync Engine.
type ServerFrame struct {
	Type        string      `json:"type"` // handshake.ack, sync.tick, sync.initial, sync.delta, conflict.detected, activity.event, resync.required, error
	RequestID   string      `json:"requestId,omitempty"`
	Timestamp   string      `json:"timestamp"`
	Protocol    string      `json:"protocol,omitempty"`
	Seq         int64       `json:"seq,omitempty"`
	ClientID    string      `json:"clientId,omitempty"`
	ClientHash  string      `json:"clientHash,omitempty"`
	HouseAlias  string      `json:"houseAlias,omitempty"`
	StackAlias  string      `json:"stackAlias,omitempty"`
	ChipAlias   string      `json:"chipAlias,omitempty"`
	HSCIAddress string      `json:"hsciAddress,omitempty"`
	RevisionID  string      `json:"revisionId,omitempty"`
	Event       interface{} `json:"event,omitempty"`
	Payload     interface{} `json:"payload,omitempty"`
	Error       string      `json:"error,omitempty"`
	Code        string      `json:"code,omitempty"`
}
