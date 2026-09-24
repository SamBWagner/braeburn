import type { CustomCommand } from "../config.js";
import type { Step } from "./types.js";

const USER_MANAGED_COMMAND_WARNING = "User-managed command — review the configured command before running it.";

export function createCustomSteps(customCommands: CustomCommand[]): Step[] {
  return customCommands.map((customCommand) => ({
    id: `custom-${customCommand.id}`,
    name: customCommand.name,
    description: customCommand.command,
    categoryId: "custom",
    promptQuestion: `Run user-managed command "${customCommand.name}"?`,
    warning: USER_MANAGED_COMMAND_WARNING,
    checkIsAvailable: async () => true,
    run: async (context) => {
      await context.runStep(customCommand.command);
    },
  }));
}
