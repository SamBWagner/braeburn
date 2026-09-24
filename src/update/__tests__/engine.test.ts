import { describe, it, expect, vi } from "vitest";
import { CURRENT_OUTPUT_LINE_LIMIT, runUpdateEngine, type ConfirmationAnswer } from "../engine.js";
import type { Step, StepRunContext } from "../../steps/index.js";
import type { CommandOutputLine } from "../../runner.js";
import { ShellCommandCanceledError } from "../../runner.js";
import { countFailedSteps } from "../state.js";

function makeStep(overrides: Partial<Step> = {}): Step {
  return {
    id: "test",
    name: "Test",
    description: "A test step",
    categoryId: "cli-tools",
    checkIsAvailable: async () => true,
    run: async () => {},
    ...overrides,
  };
}

function createEngineDependencies() {
  const shellCommands: string[] = [];
  const logLines: string[] = [];

  const createLogWriter = vi.fn(async () => {
    return async (line: string) => {
      logLines.push(line);
    };
  });

  const runCommand = vi.fn(async (options: {
    shellCommand: string;
    onOutputLine: (line: CommandOutputLine) => void;
    logWriter: (line: string) => Promise<void>;
  }) => {
    shellCommands.push(options.shellCommand);
    await options.logWriter(options.shellCommand);
    options.onOutputLine({ text: options.shellCommand, source: "stdout" });
  });

  const createStepRunContext = (
    onOutputLine: (line: CommandOutputLine) => void,
    logWriter: (line: string) => Promise<void>,
  ): StepRunContext => ({
    onOutputLine,
    logWriter,
    runStep: async (shellCommand) => {
      shellCommands.push(shellCommand);
      await logWriter(shellCommand);
      onOutputLine({ text: shellCommand, source: "stdout" });
    },
    runStepAndCaptureOutput: async (shellCommand) => {
      shellCommands.push(shellCommand);
      await logWriter(shellCommand);
      onOutputLine({ text: shellCommand, source: "stdout" });
      return shellCommand;
    },
    captureOutput: async () => "",
  });

  return {
    shellCommands,
    logLines,
    dependencies: {
      createLogWriter,
      runCommand,
      createStepRunContext,
    },
  };
}

describe("runUpdateEngine", () => {
  it("runs an available step and marks it complete", async () => {
    const { shellCommands, dependencies } = createEngineDependencies();
    const runStep = vi.fn(async (context: StepRunContext) => {
      await context.runStep("npm update -g");
    });
    const states: string[] = [];

    const result = await runUpdateEngine({
      steps: [makeStep({ id: "npm", name: "npm", run: runStep })],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [{ label: "Node", value: "v24.0.0" }],
      onStateChanged: (state) => {
        states.push(state.currentPhase);
      },
      dependencies,
    });

    expect(runStep).toHaveBeenCalledOnce();
    expect(shellCommands).toEqual(["npm update -g"]);
    expect(result.completedStepRecords).toEqual([{ phase: "complete", summaryNote: "updated" }]);
    expect(result.versionReport).toEqual([{ label: "Node", value: "v24.0.0" }]);
    expect(states).toContain("running");
    expect(states.at(-1)).toBe("complete");
  });

  it("uses a step-specific prompt question and warning", async () => {
    const { dependencies } = createEngineDependencies();
    const prompts: { question: string; warning: string | undefined }[] = [];

    await runUpdateEngine({
      steps: [makeStep({
        id: "custom-claude-code",
        name: "Claude Code",
        promptQuestion: "Run user-managed command \"Claude Code\"?",
        warning: "User-managed command — review the configured command before running it.",
      })],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: (state) => {
        if (state.currentPrompt) {
          prompts.push({
            question: state.currentPrompt.question,
            warning: state.currentPrompt.warning,
          });
        }
      },
      dependencies,
    });

    expect(prompts).toContainEqual({
      question: "Run user-managed command \"Claude Code\"?",
      warning: "User-managed command — review the configured command before running it.",
    });
  });

  it("skips installable unavailable steps when the user declines install", async () => {
    const { dependencies } = createEngineDependencies();
    const runStep = vi.fn(async () => {});

    const result = await runUpdateEngine({
      steps: [
        makeStep({
          id: "mas",
          name: "Mac App Store",
          brewPackageToInstall: "mas",
          checkIsAvailable: async () => false,
          run: runStep,
        }),
      ],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "no",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(runStep).not.toHaveBeenCalled();
    expect(result.completedStepRecords).toEqual([{ phase: "skipped" }]);
  });

  it("marks unavailable non-installable steps as not available", async () => {
    const { dependencies } = createEngineDependencies();
    const runStep = vi.fn(async () => {});

    const result = await runUpdateEngine({
      steps: [
        makeStep({
          id: "custom",
          name: "Custom Tool",
          checkIsAvailable: async () => false,
          run: runStep,
        }),
      ],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(runStep).not.toHaveBeenCalled();
    expect(result.completedStepRecords).toEqual([{ phase: "not-available", summaryNote: "not installed" }]);
  });

  it("switches to auto-accept after a force answer", async () => {
    const { shellCommands, dependencies } = createEngineDependencies();
    const answers: ConfirmationAnswer[] = ["force"];
    let answerIndex = 0;

    const stepOneRun = vi.fn(async (context: StepRunContext) => {
      await context.runStep("step-one");
    });
    const stepTwoRun = vi.fn(async (context: StepRunContext) => {
      await context.runStep("step-two");
    });

    const result = await runUpdateEngine({
      steps: [
        makeStep({ id: "one", name: "One", run: stepOneRun }),
        makeStep({ id: "two", name: "Two", run: stepTwoRun }),
      ],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => {
        const answer = answers[answerIndex] ?? "yes";
        answerIndex += 1;
        return answer;
      },
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(answerIndex).toBe(1);
    expect(stepOneRun).toHaveBeenCalledOnce();
    expect(stepTwoRun).toHaveBeenCalledOnce();
    expect(shellCommands).toEqual(["step-one", "step-two"]);
    expect(result.completedStepRecords).toEqual([
      { phase: "complete", summaryNote: "updated" },
      { phase: "complete", summaryNote: "updated" },
    ]);
  });

  it("returns to interactive prompts after a user-canceled step", async () => {
    const { dependencies } = createEngineDependencies();
    const answers: ConfirmationAnswer[] = ["force", "yes"];
    let answerIndex = 0;

    const canceledStepRun = vi.fn(async () => {
      throw new ShellCommandCanceledError("step-one", new Error("SIGTERM"));
    });
    const stepTwoRun = vi.fn(async (context: StepRunContext) => {
      await context.runStep("step-two");
    });

    const result = await runUpdateEngine({
      steps: [
        makeStep({ id: "one", name: "One", run: canceledStepRun }),
        makeStep({ id: "two", name: "Two", run: stepTwoRun }),
      ],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => {
        const answer = answers[answerIndex] ?? "yes";
        answerIndex += 1;
        return answer;
      },
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(answerIndex).toBe(2);
    expect(canceledStepRun).toHaveBeenCalledOnce();
    expect(stepTwoRun).toHaveBeenCalledOnce();
    expect(result.completedStepRecords).toEqual([
      {
        phase: "failed",
        summaryNote: "canceled by user",
        logStepId: "one",
        failureOutputLines: [{ text: "Command canceled by user: step-one", source: "stderr" }],
      },
      { phase: "complete", summaryNote: "updated" },
    ]);
  });

  it("preserves streamed output lines on failed steps", async () => {
    const { dependencies } = createEngineDependencies();

    const failedRun = vi.fn(async (context: StepRunContext) => {
      context.onOutputLine({ text: "err-before-fail", source: "stderr" });
      throw new Error("step exploded");
    });

    const result = await runUpdateEngine({
      steps: [makeStep({ id: "nvm", name: "Node.js (nvm)", run: failedRun })],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(result.completedStepRecords).toEqual([
      {
        phase: "failed",
        summaryNote: "step exploded",
        logStepId: "nvm",
        failureOutputLines: [{ text: "err-before-fail", source: "stderr" }],
      },
    ]);
  });

  it("keeps only the latest output lines in update state", async () => {
    const { dependencies } = createEngineDependencies();

    const failedRun = vi.fn(async (context: StepRunContext) => {
      for (let lineNumber = 1; lineNumber <= CURRENT_OUTPUT_LINE_LIMIT + 5; lineNumber += 1) {
        context.onOutputLine({ text: `line-${lineNumber}`, source: "stdout" });
      }
      throw new Error("step exploded");
    });

    const result = await runUpdateEngine({
      steps: [makeStep({ id: "npm", name: "npm", run: failedRun })],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    const completedStepRecord = result.completedStepRecords[0];
    expect(completedStepRecord.failureOutputLines).toHaveLength(CURRENT_OUTPUT_LINE_LIMIT);
    expect(completedStepRecord.failureOutputLines?.[0]).toEqual({ text: "line-6", source: "stdout" });
    expect(completedStepRecord.failureOutputLines?.at(-1)).toEqual({ text: `line-${CURRENT_OUTPUT_LINE_LIMIT + 5}`, source: "stdout" });
  });

  it("creates a fallback failure output line when a step throws without streamed output", async () => {
    const { dependencies } = createEngineDependencies();

    const failedRun = vi.fn(async () => {
      throw new Error("Command failed with exit code 3");
    });

    const result = await runUpdateEngine({
      steps: [makeStep({ id: "nvm", name: "Node.js (nvm)", run: failedRun })],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(result.completedStepRecords).toEqual([
      {
        phase: "failed",
        summaryNote: "Command failed with exit code 3",
        logStepId: "nvm",
        failureOutputLines: [{ text: "Command failed with exit code 3", source: "stderr" }],
      },
    ]);
  });

  it("stores install failures under the install log step id", async () => {
    const { dependencies } = createEngineDependencies();
    dependencies.runCommand = vi.fn(async () => {
      throw new Error("brew install failed");
    });

    const result = await runUpdateEngine({
      steps: [
        makeStep({
          id: "mas",
          name: "Mac App Store",
          brewPackageToInstall: "mas",
          checkIsAvailable: async () => false,
        }),
      ],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(result.completedStepRecords).toEqual([
      {
        phase: "failed",
        summaryNote: "brew install failed",
        logStepId: "mas-install",
        failureOutputLines: [{ text: "brew install failed", source: "stderr" }],
      },
    ]);
  });

  it("counts failed completed steps for mixed outcomes", async () => {
    const { dependencies } = createEngineDependencies();

    const failedRun = vi.fn(async () => {
      throw new Error("first failed");
    });
    const successfulRun = vi.fn(async (context: StepRunContext) => {
      await context.runStep("second succeeded");
    });

    const result = await runUpdateEngine({
      steps: [
        makeStep({ id: "first", name: "First", run: failedRun }),
        makeStep({ id: "second", name: "Second", run: successfulRun }),
      ],
      promptMode: "interactive",
      version: "1.0.0",
      logoVisibility: "hidden",
      askForConfirmation: async () => "yes",
      collectVersions: async () => [],
      onStateChanged: () => {},
      dependencies,
    });

    expect(countFailedSteps(result.completedStepRecords)).toBe(1);
  });
});
