import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOEmbedTitle, getCachedOEmbedMetadata, rememberOEmbedMetadata } from '../oembed.ts';

vi.mock('../../core/log.ts', () => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

/** YouTube names a list only at the list's own address. */
function stubTitles(listTitle: string | null): string[] {
  const asked: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const address = new URL(String(input)).searchParams.get('url')!;
      asked.push(address);
      if (!address.includes('/playlist?')) {
        return Response.json({ title: 'Video name', author_name: 'Video channel' });
      }
      return listTitle
        ? Response.json({ title: listTitle, author_name: 'List channel' })
        : new Response('', { status: 404 });
    }),
  );
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe('fetchOEmbedTitle', () => {
  it('names the list of a link that holds a video and a list', async () => {
    const asked = stubTitles('List name');
    const metadata = vi.fn();
    await expect(
      fetchOEmbedTitle('https://www.youtube.com/watch?v=AAAAAAAAAAA&list=PL_NAMED', metadata),
    ).resolves.toBe('List name');
    expect(asked).toEqual(['https://www.youtube.com/playlist?list=PL_NAMED']);
    expect(metadata).toHaveBeenCalledExactlyOnceWith({
      title: 'List name',
      authorName: 'List channel',
    });
  });

  it('keeps the title of the video when YouTube does not name the list', async () => {
    stubTitles(null);
    const metadata = vi.fn();
    await expect(
      fetchOEmbedTitle('https://www.youtube.com/watch?v=BBBBBBBBBBB&list=PL_UNNAMED', metadata),
    ).resolves.toBe('Video name');
    expect(metadata).toHaveBeenCalledExactlyOnceWith({
      title: 'Video name',
      authorName: 'Video channel',
    });
  });

  it('asks for the video alone when its list is a Mix that is never added', async () => {
    const asked = stubTitles('Mix');
    const link = 'https://www.youtube.com/watch?v=CCCCCCCCCCC&list=RDCCCCCCCCCCC';
    await expect(fetchOEmbedTitle(link)).resolves.toBe('Video name');
    expect(asked).toEqual([link]);
  });
});

describe('getCachedOEmbedMetadata', () => {
  it('knows a link with a list by the answer for the list', () => {
    const link = 'https://www.youtube.com/watch?v=AAAAAAAAAAA&list=PL_REMEMBERED';
    rememberOEmbedMetadata(link, { title: 'Video name', author_name: 'Video channel' });
    expect(getCachedOEmbedMetadata(link)).toBeNull();
    rememberOEmbedMetadata('https://www.youtube.com/playlist?list=PL_REMEMBERED', {
      title: 'List name',
      author_name: 'List channel',
    });
    expect(getCachedOEmbedMetadata(link)).toEqual({
      title: 'List name',
      authorName: 'List channel',
    });
  });

  it('keeps no answer without a title', () => {
    const link = 'https://www.youtube.com/watch?v=noTitleHere';
    rememberOEmbedMetadata(link, { author_name: 'Channel' });
    expect(getCachedOEmbedMetadata(link)).toBeNull();
  });
});
