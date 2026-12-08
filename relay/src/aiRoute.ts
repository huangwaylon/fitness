// The Workers AI routes' shared opening (`/stt` sttRoute.ts, `/grade` gradeRoute.ts): auth.ts keyedRoute (CORS and the
// method, the off switch or no binding: 503, any of the three keys: else 401), then the route's body
// with a `done` that answers and logs the route's one event. Only a person's calls are logged (a stranger's flood
// never spends the log's requests); a refusal by the cap is level 1, any other failure 2.
import { keyedRoute, type KeyedEnv } from './auth.ts';
import type { RelayEvent } from './log.ts';
import type { Who } from '../../app/src/lib/contract/api.ts';

export interface AiEnv<A> extends KeyedEnv {
  off: boolean;
  /** One of the role's calls today (index.ts capOf: log.ts spend), false when spent; never rejects. */
  spend(role: Who): Promise<boolean>;
  ai: A | undefined;
  log(evs: RelayEvent[]): void;
  now(): number;
}

/** A Workers AI text model (the `AI` binding): /grade's and the places' categories. */
export interface AiModel {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

/** A text model's input for one JSON answer: the system and user messages, the answer's JSON schema, temperature 0,
 *  no thinking, at most `maxTokens`. */
export const aiJsonInput = (system: string, user: string, schema: object, maxTokens: number): Record<string, unknown> => ({
  messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  response_format: { type: 'json_schema', json_schema: schema },
  chat_template_kwargs: { enable_thinking: false },
  temperature: 0,
  max_tokens: maxTokens
});

/** The model's answer as an object: Workers AI gives `response` parsed (json_schema) or as text, or an OpenAI-style
 *  `choices`; null when it isn't a JSON object. */
export function aiAnswer(out: unknown): Record<string, unknown> | null {
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  let r: unknown = o?.response ?? o?.choices?.[0]?.message?.content;
  if (typeof r === 'string') {
    const a = r.indexOf('{'), b = r.lastIndexOf('}');
    try {
      r = a >= 0 && b > a ? JSON.parse(r.slice(a, b + 1)) : null;
    } catch {
      return null;
    }
  }
  return r && typeof r === 'object' && !Array.isArray(r) ? (r as Record<string, unknown>) : null;
}

type AiErr = 'off' | 'too_large' | 'bad_request' | 'capped' | 'ai';

export interface AiCall<A> {
  ai: A;
  role: Who;
  /** The answer (`body`, else `{ok: false, error}`), its status, and the route's log event with `d` and the time. */
  done(status: number, d: Record<string, unknown>, err?: AiErr, body?: object): Response;
  /** A bare 204, unlogged (/stt's warm-up: an empty body). */
  warm(): Response;
}

export async function aiRoute<A>(req: Request, env: AiEnv<A>, event: 'stt' | 'grade', body: (c: AiCall<A>) => Promise<Response>): Promise<Response> {
  const k = keyedRoute(req, env, { off: env.off || !env.ai });
  if (k instanceof Response) return k;
  const { role, headers, json } = k;
  const t0 = env.now();
  return body({
    ai: env.ai!,
    role,
    done: (status, d, err, out = { ok: false, error: err }) => {
      env.log([{ e: event, l: err && err !== 'capped' ? 2 : 1, role, d: { ms: env.now() - t0, ...d, ok: !err, ...(err ? { err } : {}) } }]);
      return json(out, status);
    },
    warm: () => new Response(null, { status: 204, headers })
  });
}
