/**
 * @vitest-environment jsdom
 *
 * Every file that is played enters the audio graph at one input. These tests
 * record the graph as it is built, with the ports of each connection, and pin
 * the way from that input to the two output channels for every speaker role.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeAudioContext,
  type FakeAudioContext,
  type FakeNode,
} from './__helpers__/fake-audio-context.ts';

const h = vi.hoisted(() => ({ ctx: null as unknown as FakeAudioContext }));

vi.mock('../context.ts', () => ({ getAudioContext: () => h.ctx, ensureRunning: async () => {} }));
vi.mock('../context-recovery.ts', () => ({ bindAudioContextInterruptionRecovery: () => () => {} }));
vi.mock('../../network/peer.ts', () => ({ broadcast: vi.fn() }));
vi.mock('../../network/protocol.ts', () => ({
  registerHandlers: vi.fn(),
  verifyOperator: () => true,
}));

interface Created {
  node: FakeNode;
  kind: string;
  args: unknown[];
}
interface Link {
  from: FakeNode;
  to: FakeNode;
  output: number;
  input: number;
}

/** A context that also keeps every node it made and the ports of every connection. */
function createRecordingContext() {
  const context = createFakeAudioContext();
  const created: Created[] = [];
  const links: Link[] = [];
  for (const name of Object.keys(context)) {
    const factory = context[name];
    if (!/^create(?!Buffer$)/u.test(name) || typeof factory !== 'function') continue;
    context[name] = (...args: unknown[]) => {
      const node = factory() as FakeNode;
      created.push({ node, kind: node.kind, args });
      const connect = node.connect.bind(node);
      node.connect = (destination: FakeNode, output = 0, input = 0) => {
        links.push({ from: node, to: destination, output, input });
        return connect(destination);
      };
      return node;
    };
  }
  return { context, created, links };
}

describe('the graph a played file goes through', () => {
  let recording: ReturnType<typeof createRecordingContext>;

  beforeEach(() => {
    vi.resetModules();
    recording = createRecordingContext();
    h.ctx = recording.context;
  });

  it.each([
    ['Center', 0, [1, 0, 0, 1]],
    ['Left', -1, [1, 1, 0, 0]],
    ['Right', 1, [0, 0, 1, 1]],
    ['Bass', 2, [0.5, 0.5, 0.5, 0.5]],
  ])('takes a mono and a stereo file the same way for %s', async (_name, mode, gains) => {
    const { bus } = await import('../../core/events.ts');
    await import('../channel.ts');
    const engine = await import('../engine.ts');
    await engine.initAudio();
    bus.emit('audio:set-channel-mode', mode);
    h.ctx.currentTime = 1;

    // The file input keeps the channels of the file; the effects input behind
    // it owns the mix to two channels, so mono reaches both of them.
    const fileInput = engine.getFilePlaybackDestination() as unknown as FakeNode;
    const effectsInput = engine.getWidener()!.input as unknown as FakeNode;
    expect(fileInput).toMatchObject({
      kind: 'Gain',
      channelCountMode: 'max',
      channelInterpretation: 'discrete',
    });
    expect(fileInput.gain.value).toBe(1);
    expect(recording.links.filter(({ from }) => from === fileInput)).toEqual([
      { from: fileInput, to: effectsInput, output: 0, input: 0 },
    ]);
    expect(recording.links.filter(({ to }) => to === fileInput)).toEqual([]);
    expect(effectsInput).toMatchObject({
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });

    // Behind the effects only the role decides which side reaches which output.
    const roleGains = engine.getRoleGains()!;
    const paths = [
      roleGains.leftToLeft,
      roleGains.leftToRight,
      roleGains.rightToLeft,
      roleGains.rightToRight,
    ] as unknown as FakeNode[];
    expect(paths.map((node) => Number(node.gain.value.toFixed(4)))).toEqual(gains);
    expect(
      paths.map((node) => [
        recording.links.find(({ to }) => to === node)?.output,
        recording.links.find(({ from }) => from === node)?.input,
      ]),
    ).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]);

    // No node of the graph splits more than two channels.
    const splitters = recording.created.filter(({ kind }) => kind === 'ChannelSplitter');
    expect(splitters.length).toBeGreaterThan(0);
    expect(splitters.every(({ args }) => args[0] === 2)).toBe(true);
  });
});
