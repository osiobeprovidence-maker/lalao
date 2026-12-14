export type ViewOnceMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'voice'
  | 'sticker'
  | 'gif'
  | 'file';

export const VIEW_ONCE_SUPPORTED_TYPES: readonly ViewOnceMessageType[] = [
  'text',
  'image',
  'video',
  'audio',
  'voice',
  'sticker',
  'gif',
  'file',
] as const;

export function getViewOnceLabel(type: string | undefined, opened: boolean): string {
  const normalized = String(type || 'text').toLowerCase();
  if (opened) {
    switch (normalized) {
      case 'image':
        return 'Photo opened';
      case 'video':
        return 'Video opened';
      case 'voice':
        return 'Voice note opened';
      case 'audio':
        return 'Audio opened';
      case 'sticker':
        return 'Sticker opened';
      case 'gif':
        return 'GIF opened';
      case 'file':
        return 'File opened';
      default:
        return 'Message opened';
    }
  }
  switch (normalized) {
    case 'image':
      return 'View Once photo';
    case 'video':
      return 'View Once video';
    case 'voice':
      return 'View Once voice note';
    case 'audio':
      return 'View Once audio';
    case 'sticker':
      return 'View Once sticker';
    case 'gif':
      return 'View Once GIF';
    case 'file':
      return 'View Once file';
    default:
      return 'View Once message';
  }
}

export function canConsumeViewOnce(params: {
  viewOnce: boolean;
  viewOnceOpened: boolean;
  senderId: string;
  viewerId: string;
}): { allowed: boolean; reason?: string } {
  if (!params.viewOnce) {
    return { allowed: false, reason: 'This message is not a View Once message.' };
  }
  if (params.senderId === params.viewerId) {
    return { allowed: false, reason: 'Sender cannot consume their own View Once message.' };
  }
  if (params.viewOnceOpened) {
    return { allowed: false, reason: 'This View Once message has already been opened.' };
  }
  return { allowed: true };
}

export function redactViewOnceMessage<T extends {
  type?: string;
  text?: string;
  mediaUrl?: string;
  audioUrl?: string;
  viewOnce?: boolean;
  viewOnceOpened?: boolean;
  senderId: string;
}>(msg: T, viewerId: string): T {
  if (!msg.viewOnce) return msg;

  // Once consumed: redact ALL content (text, mediaUrl, audioUrl) for everyone
  if (msg.viewOnceOpened) {
    return {
      ...msg,
      text: getViewOnceLabel(msg.type, true),
      mediaUrl: undefined,
      audioUrl: undefined,
    };
  }

  // Unopened: do not leak text/media in ordinary list previews for recipient
  if (msg.senderId !== viewerId) {
    return {
      ...msg,
      text: getViewOnceLabel(msg.type, false),
      mediaUrl: undefined,
      audioUrl: undefined,
    };
  }

  return msg;
}
