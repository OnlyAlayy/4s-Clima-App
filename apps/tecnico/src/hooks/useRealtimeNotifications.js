import { useEffect } from 'react';
import { supabase } from '@4s-clima/shared/supabase';
import { formatDate } from '@4s-clima/shared/utils';
import { Capacitor } from '@capacitor/core';
import toast from 'react-hot-toast';
import hybridNotifications from '../services/hybridNotifications';
import { useWorkOrderStore } from '../stores/workOrderStore';

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Función exportada para suscribir o sincronizar la suscripción Web Push
 * vinculada al usuario logueado en Web PWA, o permisos nativos en Android.
 */
export async function registerPushSubscription(userId) {
  if (Capacitor.isNativePlatform()) {
    return hybridNotifications.requestPermission(userId);
  }

  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    throw new Error('Este navegador o dispositivo no soporta Notificaciones Push.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Permiso de notificaciones no concedido.');
  }

  const registration = await navigator.serviceWorker.ready;
  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!vapidPublicKey) {
    throw new Error('Falta configurar VITE_VAPID_PUBLIC_KEY en .env');
  }

  // Obtener suscripción existente o crear una nueva
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
    });
  }

  const subJSON = subscription.toJSON();
  if (!subJSON.endpoint || !subJSON.keys?.p256dh || !subJSON.keys?.auth) {
    throw new Error('No se pudo generar la clave de suscripción Web Push en el dispositivo.');
  }

  const { error: upsertError } = await supabase.from('push_subscriptions').upsert({
    user_id: userId,
    endpoint: subJSON.endpoint,
    p256dh: subJSON.keys.p256dh,
    auth: subJSON.keys.auth,
    updated_at: new Date().toISOString()
  }, { onConflict: 'endpoint' });

  if (upsertError) throw upsertError;

  return subscription;
}

export function useRealtimeNotifications(profile) {
  useEffect(() => {
    if (!profile || !profile.id) return;
    const userId = profile.id;
    const recentBroadcastAlerts = new Map();

    // Sincronización silenciosa ÚNICAMENTE en Web PWA si el permiso ya fue concedido previamente
    if (!Capacitor.isNativePlatform() && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(async (registration) => {
        try {
          const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
          if (!vapidPublicKey) return;

          let subscription = await registration.pushManager.getSubscription();
          if (!subscription) {
            subscription = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
            });
          }

          const subJSON = subscription.toJSON();
          if (subJSON.endpoint && subJSON.keys) {
            await supabase.from('push_subscriptions').upsert({
              user_id: userId,
              endpoint: subJSON.endpoint,
              p256dh: subJSON.keys.p256dh,
              auth: subJSON.keys.auth,
              updated_at: new Date().toISOString()
            }, { onConflict: 'endpoint' });
          }
        } catch (err) {
          console.warn('[useRealtimeNotifications] Verificación silenciosa de push:', err);
        }
      });
    }

    // 1. Canal de Realtime exclusivo para este técnico en la tabla work_orders
    const channel = supabase
      .channel(`work_orders_${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'work_orders',
          filter: `assigned_to=eq.${userId}`
        },
        (payload) => {
          console.log('[Realtime] Nueva orden recibida:', payload);
          const newOrder = payload.new;
          const orderNum = newOrder.order_number || 'Pendiente';
          hybridNotifications.scheduleNotification({
            title: 'Nueva OT asignada',
            body: `#${orderNum} · Toca para ver detalles`,
            largeBody: `Se te asignó la orden de trabajo #${orderNum}. Tocá la notificación o ingresá a la bandeja para ver cliente, dirección y checklist.`,
            summaryText: 'Nueva asignación',
            data: { orderId: newOrder.id }
          });
          window.dispatchEvent(new CustomEvent('work_orders_updated'));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'work_orders',
          filter: `assigned_to=eq.${userId}`
        },
        async (payload) => {
          console.log('[Realtime] Orden actualizada:', payload);
          const newOrder = payload.new;
          const oldOrder = payload.old;

          let title = '';
          let body = '';
          let largeBody = '';
          const orderNum = newOrder.order_number || 'N/D';

          // Detectar reasignación a este técnico
          if (oldOrder && oldOrder.assigned_to && oldOrder.assigned_to !== userId) {
            title = 'Nueva OT reasignada a vos';
            body = `#${orderNum} · Toca para ver el detalle`;
            largeBody = `Administración te reasignó la orden #${orderNum}. Tocá para revisar los avances previos, fotos y detalles del cliente.`;
          }
          // Detectar cancelación
          else if (newOrder.status === 'cancelled' && (!oldOrder || oldOrder.status !== 'cancelled')) {
            title = 'OT cancelada';
            body = `#${orderNum} dada de baja`;
            largeBody = `La orden #${orderNum} fue cancelada por administración. Ya no debés asistir a este destino.`;
            await useWorkOrderStore.getState().removeWorkOrder(newOrder.id);
          }
          // Detectar cambio de fecha/hora
          else if (
            oldOrder && (
              (newOrder.scheduled_date && newOrder.scheduled_date !== oldOrder.scheduled_date) ||
              (newOrder.scheduled_time && newOrder.scheduled_time !== oldOrder.scheduled_time)
            )
          ) {
            const fechaStr = formatDate(newOrder.scheduled_date);
            const horaStr = newOrder.scheduled_time ? ` a las ${newOrder.scheduled_time.slice(0, 5)} hs` : '';
            title = 'OT reprogramada';
            body = `#${orderNum} · Nueva fecha: ${fechaStr}${horaStr}`;
            largeBody = `La orden #${orderNum} fue reprogramada para el ${fechaStr}${horaStr}.`;
          }

          if (title) {
            hybridNotifications.scheduleNotification({
              title,
              body,
              largeBody: largeBody || body,
              summaryText: 'Actualización de OT',
              data: { orderId: newOrder.id }
            });
          }
          window.dispatchEvent(new CustomEvent('work_orders_updated'));
        }
      )
      .subscribe();

    // 2. Canal de Alertas Operativas Broadcast directas (Desasignación / Cancelación instantánea)
    const alertsChannel = supabase
      .channel(`tech_alerts_${userId}`)
      .on(
        'broadcast',
        { event: 'order_status_changed' },
        async (payload) => {
          console.log('[tech_alerts] Alerta operativa recibida:', payload);
          const data = payload.payload || payload;
          const { type, orderId, orderNumber, clientName, message } = data;

          if (type === 'unassigned' || type === 'cancelled') {
            const dedupeKey = `${type}:${orderId}`;
            const nowMs = Date.now();
            const lastSeen = recentBroadcastAlerts.get(dedupeKey) || 0;
            if (nowMs - lastSeen < 8000) {
              return;
            }
            recentBroadcastAlerts.set(dedupeKey, nowMs);

            // Eliminar de inmediato la orden de Dexie y de Zustand
            const wasCurrent = await useWorkOrderStore.getState().removeWorkOrder(orderId);

            const cleanOrderNum = orderNumber || '';
            const clientLabel = clientName ? ` (${clientName})` : '';
            const title = type === 'cancelled'
              ? 'OT cancelada por administración'
              : 'OT reasignada a otro técnico';

            const shortBody = type === 'cancelled'
              ? `#${cleanOrderNum}${clientLabel} · Dada de baja`
              : `#${cleanOrderNum}${clientLabel} · No asistir`;

            const fullBody = message || (type === 'cancelled'
              ? `La orden #${cleanOrderNum}${clientLabel} fue dada de baja por administración. Ya no debés asistir.`
              : `La orden #${cleanOrderNum}${clientLabel} fue reasignada a otro técnico por administración. Ya no debés asistir a este destino.`);

            // Notificación con sonido, vibración y texto completo expandible
            hybridNotifications.scheduleNotification({
              title,
              body: shortBody,
              largeBody: fullBody,
              summaryText: type === 'cancelled' ? 'Orden cancelada' : 'Cambio de técnico',
              data: { orderId, type }
            });

            // Verificar si el técnico tenía la orden abierta en pantalla
            const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
            const isOnOrderPage = currentPath.includes(`/orden/${orderId}`);

            if (wasCurrent || isOnOrderPage) {
              toast.error(fullBody, {
                duration: 9000,
                id: `order-revoked-${orderId}`,
                style: {
                  background: '#1e293b',
                  color: '#ffffff',
                  border: '1px solid #ef4444',
                  padding: '16px',
                  borderRadius: '16px',
                  fontWeight: '600',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)'
                }
              });

              // Redirigir a la bandeja principal si estaba navegando dentro de la orden
              if (isOnOrderPage) {
                setTimeout(() => {
                  window.location.replace('/');
                }, 1800);
              }
            }

            window.dispatchEvent(new CustomEvent('work_orders_updated'));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(alertsChannel);
    };
  }, [profile]);
}
