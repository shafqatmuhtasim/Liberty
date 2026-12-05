import type { CommandGroup } from "@liberty/ds";
import { ROOMS, ROOM_ORDER } from "./data";
import { hrefOf } from "../router";
import { useToday } from "./today-context";

/** What the Ctrl K bar offers: do something, go somewhere, or leave for the docs. */
export function useCommands(): readonly CommandGroup[] {
  const { state, api, dispatch } = useToday();
  return [
    {
      heading: "Actions",
      items: [
        { label: "Ramble to Liber", keywords: ["chat", "talk", "message"], onSelect: api.openChat },
        { label: "Start 25 minutes of focus", keywords: ["timer", "focus"], onSelect: () => { api.startTimer("Focus"); } },
        {
          label: "Lock in for 45 minutes",
          keywords: ["block", "focus", "distraction"],
          onSelect: () => {
            dispatch({ type: "preset", value: "45" });
            api.engage();
          },
        },
        {
          label: "Change scenery",
          keywords: ["atmosphere", "picture", "background"],
          // The bar gives focus back as it closes; the popover opens once it has.
          onSelect: () => {
            window.setTimeout(() => {
              api.setSceneryOpen(true);
            }, 0);
          },
        },
        { label: "Give me a 2-minute win", keywords: ["while you wait", "micro"], onSelect: api.whileIWait },
      ],
    },
    {
      heading: "Rooms",
      items: ROOM_ORDER.map((room) => ({
        label: `Go to ${ROOMS[room].name}`,
        keywords: ["room", ROOMS[room].name],
        current: state.room === room,
        onSelect: () => {
          api.go(room);
        },
      })),
    },
    {
      heading: "Design system",
      items: [
        {
          label: "Open design system docs",
          keywords: ["components", "tokens", "back", "leave"],
          onSelect: () => {
            window.location.hash = hrefOf("/");
          },
        },
      ],
    },
  ];
}
