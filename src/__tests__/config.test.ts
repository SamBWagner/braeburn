import { describe, it, expect } from "vitest";
import {
  addCustomCommandToConfig,
  isSettingEnabled,
  isStepEnabled,
  isLogoEnabled,
  applySettingToConfig,
  cleanConfigForWrite,
  createCustomCommandId,
  parseConfig,
  PROTECTED_STEP_IDS,
  removeCustomCommandFromConfig,
  type BraeburnConfig,
} from "../config.js";

function emptyConfig(): BraeburnConfig {
  return { steps: {} };
}

describe("isSettingEnabled", () => {
  it("returns true when the step key is absent from config", () => {
    expect(isSettingEnabled(emptyConfig(), "npm")).toBe(true);
  });

  it("returns true when the step is explicitly set to true", () => {
    expect(isSettingEnabled({ steps: { npm: true } }, "npm")).toBe(true);
  });

  it("returns false when the step is explicitly set to false", () => {
    expect(isSettingEnabled({ steps: { npm: false } }, "npm")).toBe(false);
  });

  it("returns true for a protected step even when set to false", () => {
    const protectedId = [...PROTECTED_STEP_IDS][0];
    expect(isSettingEnabled({ steps: { [protectedId]: false } }, protectedId)).toBe(true);
  });

  it("returns true for logo when logo key is absent", () => {
    expect(isSettingEnabled(emptyConfig(), "logo")).toBe(true);
  });

  it("returns false for logo when logo is explicitly false", () => {
    expect(isSettingEnabled({ steps: {}, logo: false }, "logo")).toBe(false);
  });

  it("returns true for logo when logo is explicitly true", () => {
    expect(isSettingEnabled({ steps: {}, logo: true }, "logo")).toBe(true);
  });

  it("returns true for an unknown step id (absent means enabled)", () => {
    expect(isSettingEnabled(emptyConfig(), "some_unknown_step")).toBe(true);
  });

  it("uses conservative defaults when defaultsProfile is conservative-v2", () => {
    const conservativeConfig: BraeburnConfig = { steps: {}, defaultsProfile: "conservative-v2" };
    expect(isSettingEnabled(conservativeConfig, "npm")).toBe(true);
    expect(isSettingEnabled(conservativeConfig, "ohmyzsh")).toBe(false);
    expect(isSettingEnabled(conservativeConfig, "macos")).toBe(false);
  });

  it("keeps Aspire disabled by default for legacy configs", () => {
    expect(isSettingEnabled(emptyConfig(), "aspire")).toBe(false);
  });

  it("keeps Aspire disabled by default for conservative configs", () => {
    const conservativeConfig: BraeburnConfig = { steps: {}, defaultsProfile: "conservative-v2" };
    expect(isSettingEnabled(conservativeConfig, "aspire")).toBe(false);
  });

  it("keeps new opt-in tools disabled by default for existing and conservative configs", () => {
    for (const stepId of ["rustup", "uv", "gh"]) {
      expect(isSettingEnabled(emptyConfig(), stepId)).toBe(false);
      expect(isSettingEnabled({ steps: {}, defaultsProfile: "conservative-v2" }, stepId)).toBe(false);
    }
  });
});

describe("isStepEnabled", () => {
  it("returns true for an enabled step", () => {
    expect(isStepEnabled(emptyConfig(), "npm")).toBe(true);
  });

  it("returns false for a disabled step", () => {
    expect(isStepEnabled({ steps: { npm: false } }, "npm")).toBe(false);
  });

  it("returns true for a protected step regardless of config", () => {
    const protectedId = [...PROTECTED_STEP_IDS][0];
    expect(isStepEnabled({ steps: { [protectedId]: false } }, protectedId)).toBe(true);
  });
});

describe("isLogoEnabled", () => {
  it("returns true when logo is absent", () => {
    expect(isLogoEnabled(emptyConfig())).toBe(true);
  });

  it("returns false when logo is false", () => {
    expect(isLogoEnabled({ steps: {}, logo: false })).toBe(false);
  });

  it("returns true when logo is true", () => {
    expect(isLogoEnabled({ steps: {}, logo: true })).toBe(true);
  });
});

describe("applySettingToConfig", () => {
  it("disables a step by setting it to false", () => {
    const result = applySettingToConfig(emptyConfig(), "npm", "disable");
    expect(result.steps.npm).toBe(false);
  });

  it("enables a step by deleting the key", () => {
    const config: BraeburnConfig = { steps: { npm: false } };
    const result = applySettingToConfig(config, "npm", "enable");
    expect(result.steps).not.toHaveProperty("npm");
  });

  it("does not mutate the original config", () => {
    const config: BraeburnConfig = { steps: { npm: false } };
    const configCopy = structuredClone(config);
    applySettingToConfig(config, "npm", "enable");
    expect(config).toEqual(configCopy);
  });

  it("disables logo by setting logo to false", () => {
    const result = applySettingToConfig(emptyConfig(), "logo", "disable");
    expect(result.logo).toBe(false);
  });

  it("enables logo by deleting the logo key", () => {
    const config: BraeburnConfig = { steps: {}, logo: false };
    const result = applySettingToConfig(config, "logo", "enable");
    expect(result).not.toHaveProperty("logo");
  });

  it("handles disabling an already-absent step", () => {
    const result = applySettingToConfig(emptyConfig(), "pip", "disable");
    expect(result.steps.pip).toBe(false);
  });

  it("handles enabling an already-absent step (no-op)", () => {
    const result = applySettingToConfig(emptyConfig(), "pip", "enable");
    expect(result.steps).not.toHaveProperty("pip");
  });

  it("applies multiple sequential changes correctly", () => {
    let config = emptyConfig();
    config = applySettingToConfig(config, "npm", "disable");
    config = applySettingToConfig(config, "pip", "disable");
    config = applySettingToConfig(config, "npm", "enable");

    expect(config.steps).not.toHaveProperty("npm");
    expect(config.steps.pip).toBe(false);
  });

  it("stores explicit true when enabling a conservative default-off step", () => {
    const conservativeConfig: BraeburnConfig = { steps: {}, defaultsProfile: "conservative-v2" };
    const result = applySettingToConfig(conservativeConfig, "ohmyzsh", "enable");
    expect(result.steps.ohmyzsh).toBe(true);
  });

  it("stores explicit true when enabling Aspire for a legacy config", () => {
    const result = applySettingToConfig(emptyConfig(), "aspire", "enable");
    expect(result.steps.aspire).toBe(true);
  });

  it("stores explicit true when enabling Aspire for a conservative config", () => {
    const conservativeConfig: BraeburnConfig = { steps: {}, defaultsProfile: "conservative-v2" };
    const result = applySettingToConfig(conservativeConfig, "aspire", "enable");
    expect(result.steps.aspire).toBe(true);
  });

  it("drops explicit value when disabling a conservative default-off step", () => {
    const conservativeConfig: BraeburnConfig = {
      steps: { ohmyzsh: true },
      defaultsProfile: "conservative-v2",
    };
    const result = applySettingToConfig(conservativeConfig, "ohmyzsh", "disable");
    expect(result.steps).not.toHaveProperty("ohmyzsh");
  });
});

describe("custom commands", () => {
  it("parses a custom command from TOML", () => {
    const config = parseConfig(`
[[custom]]
id = "oh-my-zsh"
name = "Oh My Zsh"
command = "omz update"
`);

    expect(config.custom).toEqual([
      { id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" },
    ]);
  });

  it("leaves custom commands absent for legacy configs", () => {
    expect(parseConfig("[steps]\nnpm = false\n").custom).toBeUndefined();
  });

  it.each([
    ["custom = true\n", '"custom" must be an array of custom command tables.'],
    ["[[custom]]\nid = \"bad id\"\nname = \"Tool\"\ncommand = \"tool update\"\n", '"custom[0].id" must be a lowercase slug.'],
    ["[[custom]]\nid = \"tool\"\nname = \" \"\ncommand = \"tool update\"\n", '"custom[0].name" must not be blank.'],
    ["[[custom]]\nid = \"tool\"\nname = \"Tool\"\ncommand = \" \"\n", '"custom[0].command" must not be blank.'],
  ])("rejects invalid custom configuration %s", (toml, expectedError) => {
    expect(() => parseConfig(toml)).toThrow(expectedError);
  });

  it("rejects duplicate custom command identifiers", () => {
    expect(() => parseConfig(`
[[custom]]
id = "oh-my-zsh"
name = "Oh My Zsh"
command = "omz update"

[[custom]]
id = "oh-my-zsh"
name = "Duplicate"
command = "duplicate update"
`)).toThrow('Duplicate custom command ID "oh-my-zsh".');
  });

  it("generates a stable custom command identifier", () => {
    expect(createCustomCommandId(" Oh  My_Zsh! ")).toBe("oh-my-zsh");
  });

  it("adds a generated custom command without mutating the source config", () => {
    const config = emptyConfig();

    const result = addCustomCommandToConfig(config, {
      name: "Oh My Zsh",
      command: "omz update",
    });

    expect(result).toEqual({
      id: "oh-my-zsh",
      updatedConfig: {
        steps: {},
        custom: [{ id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" }],
      },
    });
    expect(config).toEqual(emptyConfig());
  });

  it("rejects a duplicate generated custom command identifier", () => {
    const config: BraeburnConfig = {
      steps: {},
      custom: [{ id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" }],
    };

    expect(() => addCustomCommandToConfig(config, {
      name: "Oh My Zsh",
      command: "omz update",
    })).toThrow('Custom command "oh-my-zsh" already exists.');
  });

  it("removes a custom command by identifier", () => {
    const config: BraeburnConfig = {
      steps: {},
      custom: [{ id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" }],
    };

    expect(removeCustomCommandFromConfig(config, "oh-my-zsh")).toEqual({
      removedCommand: { id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" },
      updatedConfig: { steps: {}, custom: [] },
    });
  });

  it("retains custom commands when cleaning a config for write", () => {
    const custom = { id: "oh-my-zsh", name: "Oh My Zsh", command: "omz update" };

    expect(cleanConfigForWrite({ steps: { npm: false }, custom: [custom] })).toEqual({
      steps: { npm: false },
      custom: [custom],
    });
  });
});
