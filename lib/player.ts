// Instances belong to the authorized host view. Local audio also supports a
// host-owned blob URL when a licensed file provider is connected.
export interface PlaybackProvider {
  kind: "youtube" | "audio";
  load: (id: string, position: number, play: boolean) => void;
  play: () => void;
  pause: () => void;
  seek?: (seconds: number) => void;
  volume: (value: number) => void;
  time: () => number;
  duration: () => number;
  playing: () => boolean;
  destroy: () => void;
}
type Events = {
  ended: (id: string) => void;
  error: (id: string) => void;
  state: () => void;
  blocked: () => void;
};
declare global {
  interface Window {
    onYouTubeIframeAPIReady: () => void;
  }
}
let loading: Promise<typeof YT> | undefined;
function youtubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!loading)
    loading = new Promise<typeof YT>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      const fail = () => {
        clearTimeout(timer);
        loading = undefined;
        script.remove();
        reject(
          Error("The embedded player could not load. Check your connection."),
        );
      };
      const timer = setTimeout(fail, 15000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        resolve(window.YT);
      };
      script.onerror = fail;
      document.head.appendChild(script);
    });
  return loading;
}
export async function youtubeProvider(
  container: HTMLElement,
  events: Events,
  signal: AbortSignal,
): Promise<PlaybackProvider> {
  const Y = await youtubeApi();
  if (signal.aborted) throw Error("Player closed.");
  const mount = document.createElement("div");
  container.appendChild(mount);
  return new Promise((resolve, reject) => {
    let loaded = "",
      ready = false;
    const abort = () => {
      player.destroy();
      reject(Error("Player closed."));
    };
    const player = new Y.Player(mount, {
      width: "100%",
      height: "100%",
      playerVars: {
        controls: 1,
        playsinline: 1,
        loop: 0,
        rel: 0,
        origin: location.origin,
      },
      events: {
        onReady: () => {
          ready = true;
          resolve({
            kind: "youtube",
            load: (id, pos, play) => {
              loaded = id;
              if (play)
                player.loadVideoById({ videoId: id, startSeconds: pos });
              else player.cueVideoById({ videoId: id, startSeconds: pos });
            },
            play: () => player.playVideo(),
            pause: () => player.pauseVideo(),
            seek: (s) => player.seekTo(Math.max(0, s), true),
            volume: (v) => player.setVolume(v),
            time: () => player.getCurrentTime() || 0,
            duration: () => player.getDuration() || 0,
            playing: () => player.getPlayerState() === Y.PlayerState.PLAYING,
            destroy: () => {
              signal.removeEventListener("abort", abort);
              player.destroy();
            },
          });
        },
        onStateChange: (e) => {
          if (!ready) return;
          const current = (
            player as unknown as { getVideoData: () => { video_id?: string } }
          ).getVideoData()?.video_id;
          if (e.data === Y.PlayerState.ENDED && loaded && (!current || current === loaded))
            events.ended(loaded);
          else if (
            e.data === Y.PlayerState.PLAYING ||
            e.data === Y.PlayerState.PAUSED
          )
            events.state();
        },
        onError: () => {
          const video = (
            player as unknown as { getVideoData: () => { video_id?: string } }
          ).getVideoData()?.video_id;
          if (loaded && (!video || video === loaded)) events.error(loaded);
          else if (!loaded) events.blocked();
        },
        onAutoplayBlocked: () => events.blocked(),
      } as YT.Events,
    });
    signal.addEventListener("abort", abort, { once: true });
  });
}
export function audioProvider(
  events: Events,
  resolveUrl: (id: string) => string,
): PlaybackProvider {
  const audio = new Audio();
  audio.preload = "auto";
  let id = "";
  let offset = 0;
  audio.onloadedmetadata = () => {
    audio.currentTime = Math.min(offset, audio.duration || 0);
  };
  audio.onended = () => events.ended(id);
  audio.onerror = () => events.error(id);
  audio.onplay = audio.onpause = () => events.state();
  const play = () => {
    void audio.play().catch(events.blocked);
  };
  return {
    kind: "audio",
    load: (value, pos, autoplay) => {
      id = value;
      offset = pos;
      audio.src = resolveUrl(value);
      audio.load();
      if (autoplay) play();
    },
    play,
    pause: () => audio.pause(),
    seek: (s) => {
      audio.currentTime = Math.max(0, s);
    },
    time: () => audio.currentTime,
    duration: () => audio.duration || 0,
    playing: () => !audio.paused,
    volume: (v) => {
      audio.volume = v / 100;
    },
    destroy: () => {
      audio.onended = audio.onerror = audio.onpause = audio.onplay = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    },
  };
}
