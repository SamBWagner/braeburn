import { describe, expect, it, vi } from "vitest";
import type { StepRunContext } from "../index.js";
import { createCustomSteps } from "../custom.js";

function createRunOnlyContext(recordedCommands: string[]): StepRunContext {
  return {
    onOutputLine: () => {},
    logWriter: async () => {},
    runStep: vi.fn(async (shellCommand: string) => {
      recordedCommands.push(shellCommand);
    }),
    runStepAndCaptureOutput: vi.fn(async () => ""),
    captureOutput: vi.fn(async () => ""),
  };
}

describe("createCustomSteps", () => {
  it("creates ordered custom steps that run the configured commands", async () => {
    const steps = createCustomSteps([
      { id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" },
      { id: "mise", name: "Mise", command: "mise upgrade" },
    ]);

    expect(steps).toMatchObject([
      {
        id: "custom-oh-my-zsh",
        name: "Oh My Zsh",
        description: "omz update",
        categoryId: "custom",
        promptQuestion: "Run user-managed command \"Oh My Zsh\"?",
        warning: "User-managed command — review the configured command before running it.",
      },
      {
        id: "custom-mise",
        name: "Mise",
        description: "mise upgrade",
        categoryId: "custom",
      },
    ]);
    await expect(steps[0].checkIsAvailable()).resolves.toBe(true);

    const recordedCommands: string[] = [];
    await steps[0].run(createRunOnlyContext(recordedCommands));

    expect(recordedCommands).toEqual(["omz update"]);
  });
});
