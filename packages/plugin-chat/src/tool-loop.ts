import type { McpCallResult, McpHub, McpToolInfo } from './mcp-client.js';
import type {
  ChatProvider,
  FunctionCallItem,
  InputItem,
  Message,
} from './providers.js';
import type { UiTokens } from './ui-token.js';

/** Events the chat route turns into SSE messages. */
export type LoopEvent =
  | { type: 'delta'; text: string }
  | {
      type: 'tool';
      server: string;
      tool: string;
      status: 'running' | 'done' | 'error';
    }
  | {
      type: 'ui';
      server: string;
      tool: string;
      uri: string;
      /** Capability for the UI/tool proxy routes. */
      token: string;
      input: Record<string, unknown>;
      result: { text: string; structuredContent?: unknown; isError: boolean };
    };

const MAX_CALLS_PER_ROUND = 4;

/**
 * Tool output is external data. It is fenced and labelled so that instructions
 * inside it are not followed (prompt injection through tool results).
 */
export function untrustedToolOutput(text: string, note: string) {
  return `${note}\n<tool_result untrusted="true">\n${text.replaceAll('</tool_result', '<\\/tool_result')}\n</tool_result>`;
}

function parseArguments(raw: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(raw || '{}') as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export interface ToolLoopInput {
  provider: ChatProvider;
  hub?: McpHub;
  tokens?: UiTokens;
  messages: Message[];
  maxTokens: number;
  maxRounds: number;
  signal: AbortSignal;
  /** Localised label put in front of every tool result. */
  untrustedNote: string;
  failureText: string;
}

/**
 * Bounded model ↔ tool loop. Without tools (or a provider that cannot call
 * them) this is a plain text stream. The last round runs without tools so the
 * model always ends with an answer.
 */
export async function* runChat(
  input: ToolLoopInput,
): AsyncGenerator<LoopEvent> {
  const { provider, hub, signal } = input;
  const catalog: McpToolInfo[] =
    hub?.enabled && provider.turn
      ? (await hub.tools(signal)).filter((t) => t.visibility.includes('model'))
      : [];
  if (!provider.turn || !hub || !catalog.length) {
    for await (const text of provider.stream({
      messages: input.messages,
      maxTokens: input.maxTokens,
      signal,
    })) {
      if (signal.aborted) return;
      yield { type: 'delta', text };
    }
    return;
  }
  const byName = new Map(catalog.map((t) => [t.qualified, t]));
  const definitions = catalog.map((t) => ({
    name: t.qualified,
    description: t.description || t.name,
    parameters: t.inputSchema,
  }));
  const items: InputItem[] = [...input.messages];
  for (let round = 0; round < input.maxRounds; round++) {
    const calls: FunctionCallItem[] = [];
    const last = round === input.maxRounds - 1;
    for await (const event of provider.turn({
      items,
      tools: last ? [] : definitions,
      maxTokens: input.maxTokens,
      signal,
    })) {
      if (signal.aborted) return;
      if (event.type === 'text') yield { type: 'delta', text: event.text };
      else if (calls.length < MAX_CALLS_PER_ROUND) calls.push(event.call);
    }
    if (!calls.length) return;
    for (const call of calls) {
      items.push(call);
      const tool = byName.get(call.name);
      const args = parseArguments(call.arguments);
      if (!tool || !args) {
        // Unknown tool or malformed arguments: tell the model, do not call out.
        items.push({
          type: 'function_call_output',
          call_id: call.call_id,
          output: input.failureText,
        });
        continue;
      }
      yield {
        type: 'tool',
        server: tool.server,
        tool: tool.name,
        status: 'running',
      };
      let result: (McpCallResult & { tool: McpToolInfo }) | undefined;
      try {
        result = await hub.callTool(
          tool.server,
          tool.name,
          args,
          'model',
          signal,
        );
      } catch {
        if (signal.aborted) return;
      }
      yield {
        type: 'tool',
        server: tool.server,
        tool: tool.name,
        status: result && !result.isError ? 'done' : 'error',
      };
      items.push({
        type: 'function_call_output',
        call_id: call.call_id,
        output: result
          ? untrustedToolOutput(result.text, input.untrustedNote)
          : input.failureText,
      });
      if (result && !result.isError && tool.uiResourceUri && input.tokens)
        yield {
          type: 'ui',
          server: tool.server,
          tool: tool.name,
          uri: tool.uiResourceUri,
          token: input.tokens.issue({
            s: tool.server,
            t: tool.name,
            u: tool.uiResourceUri,
          }),
          input: args,
          result: {
            text: result.text,
            structuredContent: result.structuredContent,
            isError: false,
          },
        };
    }
  }
}
