import {
  rebaseRoomSettings,
  settingsFieldValues,
  type RoomSettingsIntent,
} from '../pro-room/effects-reconciliation.ts';

type FieldValue = number | boolean;

/** Names of fields, or of the equalizer and the reverb with all their fields. */
export type ChosenRoomSettings = readonly string[] | 'all';

/** Slider percentages travel as fractions of one, so equal settings can differ by a rounding. */
function isSameValue(left: FieldValue | undefined, right: FieldValue | undefined): boolean {
  return typeof left === 'number' && typeof right === 'number'
    ? Math.abs(left - right) < 1e-6
    : left === right;
}

/**
 * The room settings of a Standard room that this device changed and the room
 * has not taken yet: a slider that still moves, and an administrator's change
 * that the host has not answered. Settings from the room leave them alone.
 */
export class RoomSettingsEdits {
  /** Each field as the room has it, or as this device last asked for it. */
  #room = new Map<string, FieldValue>();
  #unanswered = new Map<string, number>();
  #newestEditId = 0;

  /** This device has the settings of the room, in every field. */
  follow(settings: RoomSettingsIntent): void {
    this.#room = settingsFieldValues(settings);
    this.#unanswered.clear();
  }

  /**
   * The changes that go to the host now, and every field of what was chosen as
   * a whole: an equal value belongs to a preset too, or two presets chosen
   * together would mix. An opt-in or a reconnect takes over every field.
   */
  send(
    local: RoomSettingsIntent,
    chosen: ChosenRoomSettings,
  ): { editId: number; fields: string[] } {
    const editId = ++this.#newestEditId;
    const values = settingsFieldValues(local);
    const unsent = new Set(this.#unsent(values));
    const fields = [...values.keys()].filter(
      (field) =>
        chosen === 'all' ||
        unsent.has(field) ||
        chosen.some((name) => field === name || field.startsWith(`${name}.`)),
    );
    for (const field of fields) {
      this.#room.set(field, values.get(field)!);
      this.#unanswered.set(field, editId);
    }
    return { editId, fields };
  }

  /** Whether the host has now answered everything that this device sent. */
  answer(editId: number): boolean {
    for (const [field, sent] of this.#unanswered) {
      if (sent <= editId) this.#unanswered.delete(field);
    }
    return editId >= this.#newestEditId;
  }

  /** The host will not answer what was sent: follow it again. */
  forgetUnanswered(): void {
    this.#unanswered.clear();
  }

  /** The settings of the room with this device's own changes on top. */
  rebase(local: RoomSettingsIntent, room: RoomSettingsIntent): RoomSettingsIntent {
    const own = new Set([...this.#unanswered.keys(), ...this.#unsent(settingsFieldValues(local))]);
    for (const [field, value] of settingsFieldValues(room)) {
      if (!this.#unanswered.has(field)) this.#room.set(field, value);
    }
    return rebaseRoomSettings(local, room, own);
  }

  #unsent(local: ReadonlyMap<string, FieldValue>): string[] {
    return [...local].flatMap(([field, value]) =>
      isSameValue(value, this.#room.get(field)) ? [] : [field],
    );
  }
}
