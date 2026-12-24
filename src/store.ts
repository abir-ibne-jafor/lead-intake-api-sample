import type { LeadInput } from "./validation.ts";

/**
 * Storage behind an interface.
 *
 * The sample ships an in-memory store so it runs anywhere with zero setup.
 * A production version swaps this class for Postgres/SQLite behind the
 * same `LeadStore` contract — handlers and tests don't change.
 */

export interface Lead extends LeadInput {
  id: string;
  createdAt: string; // ISO 8601, UTC
}

export interface LeadStore {
  create(input: LeadInput): Lead;
  list(opts: { limit: number; offset: number }): { items: Lead[]; total: number };
  getById(id: string): Lead | undefined;
}

export class InMemoryLeadStore implements LeadStore {
  readonly #leads: Lead[] = [];
  readonly #now: () => Date;
  readonly #nextId: () => string;

  constructor(opts: { now?: () => Date; nextId?: () => string } = {}) {
    this.#now = opts.now ?? (() => new Date());
    this.#nextId = opts.nextId ?? (() => crypto.randomUUID());
  }

  create(input: LeadInput): Lead {
    const lead: Lead = {
      ...input,
      id: this.#nextId(),
      createdAt: this.#now().toISOString(),
    };
    this.#leads.push(lead);
    return lead;
  }

  list(opts: { limit: number; offset: number }): { items: Lead[]; total: number } {
    // Newest first — the order an inbox-style UI wants.
    const newestFirst = [...this.#leads].reverse();
    return {
      items: newestFirst.slice(opts.offset, opts.offset + opts.limit),
      total: this.#leads.length,
    };
  }

  getById(id: string): Lead | undefined {
    return this.#leads.find((lead) => lead.id === id);
  }
}
