export type NativePort = {
  command(name: string, payload: string): Promise<void>;
  getSnapshot(): Promise<string>;
  subscribe(listener: (json: string) => void): () => void;
};

type PlaybackNative = {
  command(name: string, payload: string): Promise<void>;
  getSnapshot(): Promise<string>;
  addListener(eventName: string, listener: (event: { json?: string }) => void): { remove(): void };
};

/** The module is loaded on the first call so unit tests never touch Expo. */
export function liveNativePort(): NativePort {
  let mod: PlaybackNative | null = null;
  const native = () => {
    if (!mod) {
      const { requireNativeModule } = require('expo') as {
        requireNativeModule: (name: string) => PlaybackNative;
      };
      mod = requireNativeModule('JellyfyPlayback');
    }
    return mod;
  };
  return {
    command: (name, payload) => native().command(name, payload),
    getSnapshot: () => native().getSnapshot(),
    subscribe: (listener) => {
      const subscription = native().addListener('onPlayback', (event) => {
        if (typeof event?.json === 'string') listener(event.json);
      });
      return () => subscription.remove();
    },
  };
}
