import OpenAI from 'openai';
import type { Env } from '@kieksme/csp-sdk';
export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
export interface ChatInput {
  messages: Message[];
  maxTokens: number;
  signal: AbortSignal;
}
/** A function the model may call; `parameters` is a JSON schema object. */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}
export interface FunctionCallItem {
  type: 'function_call';
  call_id: string;
  name: string;
  arguments: string;
}
export interface FunctionCallOutputItem {
  type: 'function_call_output';
  call_id: string;
  output: string;
}
export type InputItem = Message | FunctionCallItem | FunctionCallOutputItem;
export interface TurnInput {
  items: InputItem[];
  tools: ToolDefinition[];
  maxTokens: number;
  signal: AbortSignal;
}
export type TurnEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; call: FunctionCallItem };
export interface ChatProvider {
  stream(input: ChatInput): AsyncIterable<string>;
  /**
   * One model turn with tool support. Only providers that map tools implement
   * it (OpenAI, Azure); Ollama stays text-only for now.
   */
  turn?(input: TurnInput): AsyncIterable<TurnEvent>;
}
// Ollama NDJSON can split a Unicode character or record across network chunks.
export async function* readNDJSON(
  response: Response,
): AsyncGenerator<Record<string, unknown>> {
  if (!response.ok || !response.body)
    throw new Error('AI provider unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield JSON.parse(line);
      }
      if (done) break;
    }
    if (buffer.trim()) yield JSON.parse(buffer);
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
export function createProvider(
  env: Env,
  fetcher: typeof fetch = fetch,
): ChatProvider {
  if (env.CSP_CHAT_PROVIDER === 'ollama')
    return {
      async *stream({ messages, maxTokens, signal }) {
        const base = (
          env.CSP_CHAT_OLLAMA_URL ?? 'http://localhost:11434'
        ).replace(/\/$/, '');
        const response = await fetcher(base + '/api/chat', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: env.CSP_CHAT_MODEL,
            messages,
            stream: true,
            options: { num_predict: maxTokens },
          }),
        });
        for await (const event of readNDJSON(response)) {
          if (event.error) throw new Error('AI provider error');
          const message = event.message as { content?: string } | undefined;
          if (message?.content) yield message.content;
        }
      },
    };
  const azure = env.CSP_CHAT_PROVIDER === 'azure';
  const baseURL = azure
    ? env.CSP_CHAT_AZURE_ENDPOINT!.replace(/\/$/, '') + '/openai/v1/'
    : (env.CSP_CHAT_OPENAI_URL ?? 'https://api.openai.com/v1');
  const apiKey = azure
    ? env.CSP_CHAT_AZURE_API_KEY!
    : env.CSP_CHAT_OPENAI_API_KEY!;
  const client = new OpenAI({
    apiKey,
    baseURL,
    fetch: fetcher,
    maxRetries: 0,
    ...(azure ? { defaultHeaders: { 'api-key': apiKey } } : {}),
  });
  async function* turn({
    items,
    tools,
    maxTokens,
    signal,
  }: TurnInput): AsyncGenerator<TurnEvent> {
    const response = await client.responses.create(
      {
        model: env.CSP_CHAT_MODEL!,
        input: items as never,
        max_output_tokens: maxTokens,
        store: false,
        stream: true,
        ...(tools.length
          ? {
              tools: tools.map((tool) => ({
                type: 'function' as const,
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
                strict: false,
              })),
            }
          : {}),
      },
      { signal },
    );
    for await (const event of response) {
      if (event.type === 'response.output_text.delta')
        yield { type: 'text', text: event.delta };
      else if (
        event.type === 'response.output_item.done' &&
        event.item.type === 'function_call'
      )
        yield {
          type: 'tool_call',
          call: {
            type: 'function_call',
            call_id: event.item.call_id,
            name: event.item.name,
            arguments: event.item.arguments,
          },
        };
      else if (
        event.type === 'error' ||
        event.type === 'response.failed' ||
        event.type === 'response.incomplete'
      )
        throw new Error('AI provider response incomplete');
    }
  }
  return {
    async *stream({ messages, maxTokens, signal }) {
      for await (const event of turn({
        items: messages,
        tools: [],
        maxTokens,
        signal,
      }))
        if (event.type === 'text') yield event.text;
    },
    turn,
  };
}
