// Package guardapi wire codec: uint32 length-prefixed (<=64 KiB) versioned JSON
// for \\.\pipe\liberty-guard. Verbs are strictly Warden's methods — no SetPolicy, no Unlock.
package guardapi

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

const (
	MaxFrameBytes  = 64 * 1024
	WireVersion    = 1
	PipeNameGuard  = `\\.\pipe\liberty-guard`
	PipeNameAgents = `\\.\pipe\liberty-agents`
)

var (
	ErrFrameTooLarge = errors.New("guardapi: frame exceeds 64 KiB limit")
	ErrBadVersion    = errors.New("guardapi: unsupported wire version")
)

type WireRequest struct {
	Version  int               `json:"v"`
	Method   string            `json:"method"` // "status" | "apply" | "advance" | "put_roast_kit"
	Edits    []json.RawMessage `json:"edits,omitempty"`
	Attempt  AttemptID         `json:"attempt,omitempty"`
	Input    json.RawMessage   `json:"input,omitempty"`
	RoastKit *RoastKit         `json:"roastKit,omitempty"`
}

type WireResponse struct {
	Version int     `json:"v"`
	Status  *Status `json:"status,omitempty"`
	Error   string  `json:"error,omitempty"`
}

func WriteFrame(w io.Writer, v any) error {
	body, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(body) > MaxFrameBytes {
		return ErrFrameTooLarge
	}
	var lenBuf [4]byte
	binary.BigEndian.PutUint32(lenBuf[:], uint32(len(body)))
	if _, err := w.Write(lenBuf[:]); err != nil {
		return err
	}
	_, err = w.Write(body)
	return err
}

func ReadFrame(r io.Reader, dst any) error {
	var lenBuf [4]byte
	if _, err := io.ReadFull(r, lenBuf[:]); err != nil {
		return err
	}
	n := binary.BigEndian.Uint32(lenBuf[:])
	if n == 0 || n > MaxFrameBytes {
		return ErrFrameTooLarge
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		return err
	}
	return json.Unmarshal(buf, dst)
}

func EncodeEdit(e Edit) (json.RawMessage, error) {
	switch v := e.(type) {
	case LockStart:
		return marshalTagged("lock.start", v)
	case LockExtend:
		return marshalTagged("lock.extend", v)
	case BlockAdd:
		return marshalTagged("block.add", v)
	case AllowRemove:
		return marshalTagged("allow.remove", v)
	case ScheduleAdd:
		return marshalTagged("schedule.add", v)
	case GauntletTighten:
		return marshalTagged("gauntlet.tighten", v)
	case LockShorten:
		return marshalTagged("lock.shorten", v)
	case LockRelease:
		return marshalTagged("lock.release", v)
	case BlockRemove:
		return marshalTagged("block.remove", v)
	case AllowAdd:
		return marshalTagged("allow.add", v)
	case ScheduleRemove:
		return marshalTagged("schedule.remove", v)
	case GauntletLoosen:
		return marshalTagged("gauntlet.loosen", v)
	default:
		return nil, fmt.Errorf("guardapi: unknown edit type %T", e)
	}
}

func DecodeEdit(raw json.RawMessage) (Edit, error) {
	var tag struct {
		Edit string `json:"edit"`
	}
	if err := json.Unmarshal(raw, &tag); err != nil {
		return nil, err
	}
	switch tag.Edit {
	case "lock.start":
		var v LockStart
		return v, json.Unmarshal(raw, &v)
	case "lock.extend":
		var v LockExtend
		return v, json.Unmarshal(raw, &v)
	case "block.add":
		var v BlockAdd
		return v, json.Unmarshal(raw, &v)
	case "allow.remove":
		var v AllowRemove
		return v, json.Unmarshal(raw, &v)
	case "schedule.add":
		var v ScheduleAdd
		return v, json.Unmarshal(raw, &v)
	case "gauntlet.tighten":
		var v GauntletTighten
		return v, json.Unmarshal(raw, &v)
	case "lock.shorten":
		var v LockShorten
		return v, json.Unmarshal(raw, &v)
	case "lock.release":
		return LockRelease{}, nil
	case "block.remove":
		var v BlockRemove
		return v, json.Unmarshal(raw, &v)
	case "allow.add":
		var v AllowAdd
		return v, json.Unmarshal(raw, &v)
	case "schedule.remove":
		var v ScheduleRemove
		return v, json.Unmarshal(raw, &v)
	case "gauntlet.loosen":
		var v GauntletLoosen
		return v, json.Unmarshal(raw, &v)
	default:
		return nil, fmt.Errorf("guardapi: unknown edit verb %q", tag.Edit)
	}
}

func EncodeInput(in Input) (json.RawMessage, error) {
	switch v := in.(type) {
	case Poll:
		return json.Marshal(struct {
			Kind string `json:"kind"`
		}{Kind: "poll"})
	case Type:
		return json.Marshal(struct {
			Kind   string `json:"kind"`
			Append string `json:"append"`
		}{Kind: "type", Append: v.Append})
	case Next:
		return json.Marshal(struct {
			Kind string `json:"kind"`
		}{Kind: "next"})
	case Hold:
		return json.Marshal(struct {
			Kind string `json:"kind"`
			Down bool   `json:"down"`
		}{Kind: "hold", Down: v.Down})
	case NeverMind:
		return json.Marshal(struct {
			Kind string `json:"kind"`
		}{Kind: "never_mind"})
	default:
		return nil, fmt.Errorf("guardapi: unknown gauntlet input %T", in)
	}
}

func DecodeInput(raw json.RawMessage) (Input, error) {
	var env struct {
		Kind   string `json:"kind"`
		Append string `json:"append"`
		Down   bool   `json:"down"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return nil, err
	}
	switch env.Kind {
	case "poll":
		return Poll{}, nil
	case "type":
		return Type{Append: env.Append}, nil
	case "next":
		return Next{}, nil
	case "hold":
		return Hold{Down: env.Down}, nil
	case "never_mind":
		return NeverMind{}, nil
	default:
		return nil, fmt.Errorf("guardapi: unknown gauntlet input %q", env.Kind)
	}
}

func marshalTagged(verb string, payload any) (json.RawMessage, error) {
	base, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	var m map[string]any
	if err := json.Unmarshal(base, &m); err != nil {
		return nil, err
	}
	if m == nil {
		m = map[string]any{}
	}
	m["edit"] = verb
	return json.Marshal(m)
}
