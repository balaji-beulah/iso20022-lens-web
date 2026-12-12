import scenariosJson from '../vendor/data/scenarios.json';
import reasonsJson from '../vendor/data/reasonCodes.json';
import elementsJson from '../vendor/data/elements.json';
import messagesJson from '../vendor/data/messages.json';
import type { ReasonSets } from '../vendor/simulator/builders';
import type { ScenarioFile } from '../vendor/simulator/engine';

export interface ElementInfo {
  name: string;
  description: string;
  type: string;
  mandatory: boolean;
}

export interface MessageInfo {
  id: string;
  title: string;
  summary: string;
  sample: string;
}

export interface FamilyInfo {
  family: string;
  description: string;
  messages: MessageInfo[];
}

declare const __VERSION__: string;

export const scenarioFile = scenariosJson as unknown as ScenarioFile;
export const reasons = reasonsJson as unknown as ReasonSets;
export const elements = elementsJson as unknown as Record<string, ElementInfo>;
export const families = messagesJson as unknown as FamilyInfo[];
export const VERSION: string = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';

/** Only own properties count, so a tag called "constructor" or "toString" finds nothing. */
export function elementInfo(name: string): ElementInfo | undefined {
  return Object.prototype.hasOwnProperty.call(elements, name) ? elements[name] : undefined;
}

export const MARKETPLACE_URL = 'https://marketplace.visualstudio.com/items?itemName=iso20022-learning.iso20022-lens';
