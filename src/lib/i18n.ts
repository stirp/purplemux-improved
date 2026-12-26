import useConfigStore from '@/hooks/use-config-store';

type TMessages = Record<string, Record<string, unknown>>;

let _messages: TMessages | null = null;

export const setMessages = (messages: TMessages) => {
  _messages = messages;
};

export const t = (namespace: string, key: string): string => {
  if (!_messages) return key;
  const locale = useConfigStore.getState().locale;
  const path = [...namespace.split('.'), key];
  const lookup = (messages: unknown) => {
    let value = messages;
    for (const part of path) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, part)) return;
      value = (value as Record<string, unknown>)[part];
    }
    return typeof value === 'string' ? value : undefined;
  };
  return lookup(_messages[locale]) ?? lookup(_messages.en) ?? key;
};
