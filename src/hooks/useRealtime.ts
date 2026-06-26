import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';

export function useRealtime<T = any>(
  table: string,
  filter: string | undefined,
  callback: (payload: T) => void
) {
  const [status, setStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>('disconnected');

  useEffect(() => {
    let channel: RealtimeChannel;

    function subscribe() {
      channel = supabase
        .channel(`${table}-changes`)
        .on(
          'postgres_changes' as any,
          { event: '*', schema: 'public', table, filter },
          (payload: any) => callback(payload as T)
        )
        .subscribe((s) => {
          setStatus(s === 'SUBSCRIBED' ? 'connected' : 'reconnecting');
        });
    }

    subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [table, filter]);

  return status;
}
