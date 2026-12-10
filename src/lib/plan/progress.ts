// The steps of planning a week, as the screen names them.
import type { Report } from "@/lib/progress";

const STEPS = 5;
const meals = (count: number) => `${count} ${count === 1 ? "meal" : "meals"}`;

export const planStep = {
  library: (report: Report) => report({ step: 1, steps: STEPS, label: "Choosing from your library" }),
  ai: (report: Report, count: number) =>
    report({ step: 2, steps: STEPS, label: `Asking the AI for ${meals(count)}. This is the slow part` }),
  retry: (report: Report, count: number) =>
    report({ step: 3, steps: STEPS, label: `Asking again for ${meals(count)} that came up short` }),
  nutrition: (report: Report) => report({ step: 4, steps: STEPS, label: "Looking up nutrition" }),
  saving: (report: Report) => report({ step: 5, steps: STEPS, label: "Saving your week" }),
};
