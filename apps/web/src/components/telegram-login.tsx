'use client';
import { useEffect, useRef } from 'react';

/** Payload the Telegram Login Widget hands back; every field is signed. */
export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

declare global {
  interface Window {
    // The widget calls a globally named function, so it must live on `window`.
    onTelegramAuth?: (user: TelegramUser) => void;
  }
}

interface Props {
  botUsername: string;
  onAuth: (user: TelegramUser) => void;
}

/**
 * Renders the official Telegram Login Widget. It is an iframe the widget script
 * injects into our container, so it can only be mounted client-side and the
 * script has to be re-created when the bot changes.
 */
export function TelegramLoginWidget({ botUsername, onAuth }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onAuthRef = useRef(onAuth);

  useEffect(() => {
    onAuthRef.current = onAuth;
  }, [onAuth]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    window.onTelegramAuth = (user) => onAuthRef.current(user);

    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.setAttribute('data-telegram-login', botUsername);
    script.setAttribute('data-size', 'medium');
    script.setAttribute('data-radius', '8');
    script.setAttribute('data-userpic', 'false');
    // Grants the bot permission to message this user, which is what the tg
    // delivery channel needs later on.
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-onauth', 'onTelegramAuth(user)');
    container.appendChild(script);

    return () => {
      script.remove();
      container.innerHTML = '';
      delete window.onTelegramAuth;
    };
  }, [botUsername]);

  return <div ref={containerRef} className="min-h-9" />;
}
