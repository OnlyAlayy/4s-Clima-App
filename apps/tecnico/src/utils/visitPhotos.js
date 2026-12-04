/**
 * Utilidades para aislar y validar evidencias fotográficas por tramo / jornada (visit_id)
 * en órdenes largas o con relevos entre técnicos.
 */

export function getActiveVisit(order) {
  const visits = Array.isArray(order?.visits) ? order.visits : [];
  return visits.find((v) => v.outcome === 'in_progress') || null;
}

export function getPreviousVisits(order) {
  const visits = Array.isArray(order?.visits) ? order.visits : [];
  return visits.filter((v) => v.outcome !== 'in_progress');
}

export function doesPhotoBelongToVisit(photo, visit, order, currentUserId) {
  if (!photo) return false;
  const allVisits = Array.isArray(order?.visits) ? order.visits : [];

  if (visit) {
    if (photo.visit_id) {
      return photo.visit_id === visit.id;
    }
    // Fallback si la foto se guardó sin columna visit_id (ej. migración 039 pendiente)
    const visitStartMs = visit.started_at ? new Date(visit.started_at).getTime() : 0;
    const photoMs = photo.created_at ? new Date(photo.created_at).getTime() : 0;
    const isSameAuthor = !currentUserId || !photo.created_by || photo.created_by === currentUserId;
    return isSameAuthor && photoMs >= visitStartMs - 5000;
  }

  // Sin tramo in_progress detectado aún:
  // Si existen tramos cerrados previos en la orden, no atribuir fotos antiguas al turno nuevo.
  if (allVisits.length > 0) {
    if (photo.visit_id) return false;
    const latestEndMs = allVisits.reduce((maxMs, v) => {
      const ms = v.ended_at ? new Date(v.ended_at).getTime() : (v.started_at ? new Date(v.started_at).getTime() : 0);
      return Math.max(maxMs, ms);
    }, 0);
    const photoMs = photo.created_at ? new Date(photo.created_at).getTime() : 0;
    const isSameAuthor = !currentUserId || !photo.created_by || photo.created_by === currentUserId;
    return isSameAuthor && photoMs > latestEndMs;
  }

  // Orden heredada sin registros en work_order_visits
  return true;
}

export function splitOrderPhotosByVisit(order, currentUserId) {
  const activeVisit = getActiveVisit(order);
  const previousVisits = getPreviousVisits(order);
  const photos = Array.isArray(order?.photos) ? order.photos : [];

  const currentVisitPhotos = [];
  const previousVisitsPhotos = [];

  for (const photo of photos) {
    if (doesPhotoBelongToVisit(photo, activeVisit, order, currentUserId)) {
      currentVisitPhotos.push(photo);
    } else {
      previousVisitsPhotos.push(photo);
    }
  }

  return {
    activeVisit,
    previousVisits,
    currentVisitPhotos,
    previousVisitsPhotos,
  };
}

export function getVisitPhotoProgress(order, currentUserId) {
  const { activeVisit, previousVisits, currentVisitPhotos, previousVisitsPhotos } = splitOrderPhotosByVisit(
    order,
    currentUserId
  );

  const hasBefore = currentVisitPhotos.some((p) => p.type === 'before');
  const hasProgress = currentVisitPhotos.some((p) => p.type === 'progress');
  const hasAfter = currentVisitPhotos.some((p) => p.type === 'after');
  const hasClosingPhoto = hasProgress || hasAfter;

  return {
    activeVisit,
    previousVisits,
    currentVisitPhotos,
    previousVisitsPhotos,
    hasBefore,
    hasProgress,
    hasAfter,
    hasClosingPhoto,
  };
}
