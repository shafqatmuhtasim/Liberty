package guardsvc

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"liberty/desktop/guardapi"
)

const (
	breakGlassPoll      = time.Second
	breakGlassHoldPulse = 200 * time.Millisecond
	// Above the gauntlet's 40ms/rune minimum cadence.
	breakGlassRuneDelay = 50 * time.Millisecond
)

// BreakGlass returns the warden bound to the local-console track (3x gauntlet timers).
func (s *Service) BreakGlass() guardapi.Warden {
	return s.Warden.Bound(guardapi.TrackBreakGlass)
}

// RunBreakGlass walks the person at the local console through the break-glass gauntlet
// for releasing the active lock. Typing "never" (or ending ctx) abandons it.
func RunBreakGlass(ctx context.Context, w guardapi.Warden, in io.Reader, out io.Writer) error {
	lines := make(chan string)
	go func() {
		defer close(lines)
		sc := bufio.NewScanner(in)
		for sc.Scan() {
			select {
			case lines <- strings.TrimRight(sc.Text(), "\r"):
			case <-ctx.Done():
				return
			}
		}
	}()

	st, err := w.Apply(ctx, []guardapi.Edit{guardapi.LockRelease{}})
	if err != nil {
		return err
	}
	if st.Locked == nil {
		fmt.Fprintln(out, "No lock is active. Nothing to break.")
		return nil
	}
	if st.Gauntlet == nil {
		return errors.New("break-glass: guard did not open a gauntlet")
	}
	attempt := st.Gauntlet.Attempt
	fmt.Fprintf(out, "Break-glass unlock for %q (lock until %s). Type \"never\" at any prompt to keep the lock.\n",
		st.Locked.Why, st.Locked.Until.Local().Format(time.Kitchen))

	abandon := func() error {
		_, err := w.Advance(context.Background(), attempt, guardapi.NeverMind{})
		fmt.Fprintln(out, "Kept the lock. Good call.")
		return err
	}
	step := func(input guardapi.Input) error {
		st, err = w.Advance(ctx, attempt, input)
		return err
	}
	waitLine := func() (string, bool) {
		select {
		case l, ok := <-lines:
			return l, ok
		case <-ctx.Done():
			return "", false
		}
	}

	for {
		if ctx.Err() != nil {
			return abandon()
		}
		if st.Locked == nil {
			fmt.Fprintln(out, "Lock released.")
			return nil
		}
		if st.Gauntlet == nil || st.Gauntlet.Attempt != attempt {
			return errors.New("break-glass: gauntlet ended unexpectedly")
		}
		stage := st.Gauntlet.Stage
		switch stage.Stage {
		case "cooldown", "roast":
			if stage.Stage == "roast" {
				for _, l := range stage.RoastLines {
					fmt.Fprintf(out, "  > %s\n", l)
				}
			}
			for stage.SecondsLeft > 0 {
				fmt.Fprintf(out, "\r%s: %ds left ", stage.Stage, stage.SecondsLeft)
				select {
				case <-ctx.Done():
					return abandon()
				case l, ok := <-lines:
					if !ok || strings.EqualFold(strings.TrimSpace(l), "never") {
						return abandon()
					}
				case <-time.After(breakGlassPoll):
				}
				if err := step(guardapi.Poll{}); err != nil {
					return err
				}
				stage = st.Gauntlet.Stage
			}
			fmt.Fprintf(out, "\nPress Enter to continue.\n")
			l, ok := waitLine()
			if !ok || strings.EqualFold(strings.TrimSpace(l), "never") {
				return abandon()
			}
			if err := step(guardapi.Next{}); err != nil {
				return err
			}
		case "confession":
			fmt.Fprintf(out, "Type exactly:\n  %s\n", stage.Phrase)
			l, ok := waitLine()
			if !ok || strings.EqualFold(strings.TrimSpace(l), "never") {
				return abandon()
			}
			remaining := []rune(stage.Phrase)[stage.Accepted:]
			if l != string(remaining) && l != stage.Phrase {
				fmt.Fprintln(out, "That does not match. Try again.")
				continue
			}
			for _, r := range remaining {
				time.Sleep(breakGlassRuneDelay)
				if err := step(guardapi.Type{Append: string(r)}); err != nil {
					return err
				}
			}
		case "shame_hold":
			fmt.Fprintf(out, "Holding for %s. Keep this window open; type \"never\" to stop.\n", stage.Needed)
			if err := step(guardapi.Hold{Down: true}); err != nil {
				return err
			}
			for st.Locked != nil {
				select {
				case <-ctx.Done():
					return abandon()
				case l, ok := <-lines:
					if !ok || strings.EqualFold(strings.TrimSpace(l), "never") {
						return abandon()
					}
				case <-time.After(breakGlassHoldPulse):
				}
				if err := step(guardapi.Hold{Down: true}); err != nil {
					return err
				}
			}
		default:
			return fmt.Errorf("break-glass: unknown stage %q", stage.Stage)
		}
	}
}
