import { expect, it } from "vitest";
import { reminderDefaults } from "../reminder-prompt";

const monday = new Date(2026, 11, 28, 9, 30);

it("prepares a date in the device timezone across a year boundary", () => {
  expect(reminderDefaults("Remind me on Friday at 3:15 pm to review my week", monday))
    .toMatchObject({ title: "review my week", date: "2027-01-01", time: "15:15", repeat: "once" });
});

it("distinguishes repeating schedules from a single day", () => {
  expect(reminderDefaults("Remind me to check the pipeline every Monday at 12pm", monday))
    .toMatchObject({ title: "check the pipeline", days: [1], time: "12:00", repeat: "weekly" });
  expect(reminderDefaults("Review quotes tomorrow at 18:05", monday))
    .toMatchObject({ title: "Review quotes", date: "2026-12-29", time: "18:05" });
  expect(reminderDefaults("Call at 5", monday).title).toBe("Call at 5");
});
