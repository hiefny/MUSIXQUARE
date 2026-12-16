interface PlaylistProps {
  readonly activeIdx: number;
  readonly onAdd: () => void;
  readonly onPick: (index: number) => void;
  readonly onRemove: (index: number) => void;
  readonly playing: boolean;
  readonly tracks: readonly UiKitTrack[];
}

function Playlist({
  tracks,
  activeIdx,
  onPick,
  onRemove,
  onAdd,
  playing,
}: PlaylistProps): JSX.Element {
  return (
    <>
      <div
        className="mq-title"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <span>Playlist</span>
        <button className="mq-iconbtn" aria-label="add" onClick={onAdd}>
          <I.add />
        </button>
      </div>

      <div className="mq-list">
        {tracks.map((track, index) => {
          const active = index === activeIdx;
          return (
            <div key={index} className={'row' + (active ? ' active' : '')}>
              <button className="mq-track-leading" aria-label={`Reorder ${track.title}`}>
                <span className="idx">{index + 1}</span>
                {active &&
                  (playing ? (
                    <I.play className="mq-playback-state" />
                  ) : (
                    <I.pause className="mq-playback-state" />
                  ))}
                <I.grip className="mq-reorder-grip" />
              </button>
              {track.source === 'youtube' && (
                <a
                  className="mq-youtube-link"
                  href={`https://www.youtube.com/results?search_query=${encodeURIComponent(track.title)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <img
                    className="playlist-video-on-dark"
                    src="/icons/youtube/white-12.svg"
                    height={12}
                    alt={`Find ${track.title} on YouTube`}
                  />
                  <img
                    className="playlist-video-on-light"
                    src="/icons/youtube/grey-12.svg"
                    height={12}
                    alt={`Find ${track.title} on YouTube`}
                  />
                </a>
              )}
              <button
                className="mq-track-name"
                aria-label={`Play ${track.title}`}
                aria-pressed={active}
                onClick={() => onPick(index)}
              >
                {track.source === 'file' && <I.file className="mq-source-icon" />}
                {track.source === 'youtube-playlist' && (
                  <svg className="mq-source-icon youtube" viewBox="2 3 18 18">
                    <path d="M4 10h12v2H4zm0-4h12v2H4zm0 8h8v2H4zm10 0v6l5-3z" />
                  </svg>
                )}
                <span>{track.title}</span>
              </button>
              <button
                className="mq-track-remove"
                aria-label={`Remove ${track.title}`}
                onClick={() => onRemove(index)}
              >
                <I.close />
              </button>
            </div>
          );
        })}
      </div>

      {tracks.length === 0 && (
        <div
          style={{
            textAlign: 'center',
            color: 'var(--text-sub)',
            marginTop: 40,
            fontSize: 13,
          }}
        >
          No media yet.
        </div>
      )}
    </>
  );
}

window.Playlist = Playlist;
