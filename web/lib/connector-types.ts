export const CONNECTORS = ["classroom", "meet", "slack", "discord"] as const;
export type Connector = typeof CONNECTORS[number];

export const connectorNames: Record<Connector, string> = {
  classroom: "Google Classroom",
  meet: "Google Meet",
  slack: "Slack",
  discord: "Discord",
};

export function isConnector(value: unknown): value is Connector {
  return typeof value === "string" && CONNECTORS.some(provider => provider === value);
}

export type ConnectorItem = { title: string; url: string; note?: string };
