import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDate, roundCurrency } from '@4s-clima/shared/utils';
import { EQUIPMENT_TYPE_LABELS, WORK_ORDER_TYPE_LABELS } from '@4s-clima/shared/constants';
import QRCode from 'qrcode';
import { generateArcaInvoicePDF } from './arcaInvoicePdf';

/**
 * Función para obtener una imagen de una URL y convertirla a base64 (necesario para jsPDF)
 */
const getLogoForPDF = async (imageUrl) => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        ctx.filter = 'brightness(0) invert(1)';
        ctx.drawImage(img, 0, 0);
        
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.95),
          ratio: img.width / img.height
        });
      } catch (e) {
        console.error("CORS Error in logo canvas:", e);
        resolve(null); // Fallback so PDF generation doesn't hang
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
};

const getBase64ImageFromUrl = async (imageUrl) => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!imageUrl.startsWith('data:')) {
      img.crossOrigin = 'Anonymous';
    }
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          ratio: img.width / img.height
        });
      } catch (e) {
        console.error("CORS Error in signature/photo canvas:", e);
        resolve(null); // Prevents hanging if tainted canvas
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
};
/**
 * Prepara el PDF y retorna { url, fileName, file, blob }.
 * Configura los metadatos en jsPDF para que los visores de Chrome y Firefox
 * utilicen el nombre real del archivo al visualizarlo o guardarlo.
 * Utiliza un objeto File en lugar de un Blob genérico para que Chrome asocie
 * el nombre real en su registro interno de memoria y evite nombres UUID temporales.
 */
const savePDF = (doc, fileName) => {
  const cleanFileName = (fileName || 'documento.pdf')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  const validFileName = cleanFileName.endsWith('.pdf') ? cleanFileName : `${cleanFileName}.pdf`;

  // Asignar metadatos al PDF para que los visores muestren el nombre real
  doc.setProperties({
    title: validFileName,
    subject: validFileName,
    author: '4S Clima S.A.'
  });

  return { doc, fileName: validFileName };
};

/**
 * Guarda y descarga el PDF controlando manualmente el Blob para evitar 
 * que Chromium omita el nombre del archivo y lo guarde como un UUID.
 */
export const openAndDownloadPDF = async (generatePromise, preOpenedTab) => {
  try {
    if (preOpenedTab && !preOpenedTab.closed) {
      preOpenedTab.close();
    }
    console.log('[4S Clima PDF] Generando documento PDF...');
    const { doc, fileName } = await generatePromise;
    console.log('[4S Clima PDF] Guardando directamente a disco:', fileName);
    
    // 1. Extraemos el PDF como un archivo binario en memoria (Blob)
    const pdfBlob = doc.output('blob');

    // SOLUCIÓN A: File System Access API (Chrome, Edge, Opera)
    // Abre la ventana nativa de "Guardar como..." garantizando el nombre y extensión.
    if (window.showSaveFilePicker) {
      try {
        const fileHandle = await window.showSaveFilePicker({
          suggestedName: fileName,
          types: [{
            description: 'Documento PDF',
            accept: { 'application/pdf': ['.pdf'] },
          }],
        });
        const writable = await fileHandle.createWritable();
        await writable.write(pdfBlob);
        await writable.close();
        return { fileName };
      } catch (cancelError) {
        // Si el usuario cancela la ventana, simplemente salimos sin error
        console.log('[4S Clima PDF] Guardado cancelado por el usuario');
        return;
      }
    }

    // SOLUCIÓN B: Fallback tradicional (Firefox, Safari o si falla la API anterior)
    const url = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName; // Aquí aseguramos el nombre
    document.body.appendChild(link);
    link.click(); // Disparamos la descarga
    
    // CRÍTICO: Esperamos 2 segundos antes de borrar el enlace y la memoria.
    // Esto evita la condición de carrera y le da tiempo al gestor de Chrome de leer el nombre.
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 2000);

    return { fileName };

  } catch (err) {
    if (preOpenedTab && !preOpenedTab.closed) {
      preOpenedTab.close();
    }
    console.error('[4S Clima PDF] Error en generación/descarga:', err);
    throw err;
  }
};

export const generateWorkOrderPDF = async (wo) => {
  // Configuración inicial del PDF (A4 vertical)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 15; // Cursor Y actual

  // ==========================================
  // HEADER (Logo y Título)
  // ==========================================
  // Intentamos agregar un rectángulo para el header corporativo
  doc.setFillColor(30, 41, 59); // color surface-dark
  doc.rect(0, 0, pageWidth, 25, 'F');
  
  // Intentamos agregar el logo si existe
  try {
    const logoData = await getLogoForPDF('/logopngremito.png');
    if (logoData && logoData.dataUrl) {
      const targetHeight = 12;
      const targetWidth = targetHeight * logoData.ratio;
      doc.addImage(logoData.dataUrl, 'JPEG', 15, 6, targetWidth, targetHeight);
    } else {
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(16);
      doc.setFont("helvetica", "bold");
      doc.text("4S CLIMA", 15, 17);
    }
  } catch (err) {
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text("4S CLIMA", 15, 17);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text(`REMITO DE SERVICIO #${wo.order_number || wo.id.slice(0,8)}`, pageWidth - 15, 17, { align: "right" });

  currentY = 35;
  doc.setTextColor(50, 50, 50);

  // ==========================================
  // DATOS GENERALES
  // ==========================================
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text("DATOS DEL SERVICIO", 15, currentY);
  currentY += 8;

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  
  const clientName = wo.client?.name || 'N/D';
  const plantName = wo.plant?.name || 'N/D';
  const plantAddress = wo.plant?.address || '';
  const dateStr = formatDate(wo.scheduled_date);
  const techName = wo.assigned?.name || 'N/D';
  const woType = WORK_ORDER_TYPE_LABELS[wo.type] || wo.type;

  const leftCol = [
    `Cliente: ${clientName}`,
    `Planta: ${plantName} ${plantAddress ? `(${plantAddress})` : ''}`,
    `Tipo de Trabajo: ${woType}`
  ];

  const rightCol = [
    `Fecha Programada: ${dateStr}`,
    `Técnico Asignado: ${techName}`,
    `Estado: Completado`
  ];

  leftCol.forEach((text, i) => {
    doc.text(text, 15, currentY + (i * 6));
  });

  rightCol.forEach((text, i) => {
    doc.text(text, pageWidth / 2 + 10, currentY + (i * 6));
  });

  currentY += 22;

  // ==========================================
  // DATOS DEL EQUIPO
  // ==========================================
  if (wo.equipment) {
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("EQUIPO INTERVENIDO", 15, currentY);
    currentY += 8;

    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");

    const eqType = EQUIPMENT_TYPE_LABELS[wo.equipment.type] || wo.equipment.type;
    const eq = [
      `Tipo: ${eqType}`,
      `Marca / Modelo: ${wo.equipment.brand} ${wo.equipment.model}`,
      `N° Serie: ${wo.equipment.serial_number || 'N/D'}`,
      `Ubicación: ${wo.equipment.location_description || 'N/D'}`
    ];

    eq.forEach((text, i) => {
      doc.text(text, 15, currentY + (i * 6));
    });
    
    currentY += 28;
  }

  // ==========================================
  // CHECKLIST REALIZADO
  // ==========================================
  if (wo.checklist_items && wo.checklist_items.length > 0) {
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("TAREAS REALIZADAS (CHECKLIST)", 15, currentY);
    currentY += 4;

    const sortedItems = [...wo.checklist_items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const checklistData = sortedItems.map(item => {
      let statusStr = "N/A";
      if (item.status === 'ok') statusStr = 'OK';
      else if (item.status === 'warning') statusStr = 'Observación';
      else if (item.status === 'fail') statusStr = 'Falla';
      return [item.item_name, statusStr, item.notes || '-'];
    });

    autoTable(doc, {
      startY: currentY,
      head: [['Tarea / Inspección', 'Estado', 'Observación / Acción']],
      body: checklistData,
      theme: 'grid',
      headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 3 },
      columnStyles: {
        0: { cellWidth: 80 },
        1: { cellWidth: 25 },
        2: { cellWidth: 'auto' }
      }
    });

    currentY = doc.lastAutoTable.finalY + 15;
  }

  // Comprobar salto de página antes de fotos o firma
  if (currentY > 230) {
    doc.addPage();
    currentY = 20;
  }

  // ==========================================
  // EVIDENCIA FOTOGRÁFICA
  // ==========================================
  if (wo.photos && wo.photos.length > 0) {
    const isSurvey = Boolean(
      wo.is_survey_only ||
      wo.type === 'survey' ||
      wo.type === 'diagnostic' ||
      wo.type === 'technical_visit' ||
      wo.type === 'relevamiento' ||
      wo.type === 'evaluacion'
    );

    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text(isSurvey ? "EVIDENCIA FOTOGRÁFICA / RELEVAMIENTO" : "EVIDENCIA FOTOGRÁFICA", 15, currentY);
    currentY += 8;

    // Obtener las imágenes en base64 para incluirlas en el PDF
    const photoWidth = 55;
    const photoHeight = 38;
    let photoX = 15;

    // Desduplicar fotos únicamente si tienen la misma URL (conservando 1 a N fotos)
    const uniquePhotos = [];
    const seenUrls = new Set();
    for (const p of wo.photos) {
      const url = p.url || p.photo_url;
      if (url && !seenUrls.has(url)) {
        seenUrls.add(url);
        uniquePhotos.push(p);
      }
    }

    for (const photo of uniquePhotos) {
      if (photoX + photoWidth > pageWidth - 15) {
        photoX = 15;
        currentY += photoHeight + 14;
        if (currentY > 235) {
          doc.addPage();
          currentY = 20;
        }
      }

      try {
        const photoUrl = photo.url || photo.photo_url;
        const base64Img = await getBase64ImageFromUrl(photoUrl);
        if (base64Img && base64Img.dataUrl) {
          // Ajustar height usando el ratio para no estirar la foto
          let finalWidth = photoWidth;
          let finalHeight = photoWidth / base64Img.ratio;
          
          if (finalHeight > photoHeight) {
            finalHeight = photoHeight;
            finalWidth = finalHeight * base64Img.ratio;
          }
          
          // Centrar la imagen en su caja asignada
          const offsetX = photoX + (photoWidth - finalWidth) / 2;
          const offsetY = currentY + (photoHeight - finalHeight) / 2;

          doc.addImage(base64Img.dataUrl, 'JPEG', offsetX, offsetY, finalWidth, finalHeight);
          
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          let pLabel = "Foto";
          if (photo.type === 'before') {
            pLabel = isSurvey ? "Relevamiento inicial" : "Antes del servicio";
          } else if (photo.type === 'after') {
            pLabel = "Después del servicio";
          } else if (photo.type === 'issue') {
            pLabel = "Incidencia / Detalle";
          }
          
          doc.text(pLabel, photoX + (photoWidth / 2), currentY + photoHeight + 4, { align: 'center' });

          const caption = photo.caption || photo.notes;
          if (caption) {
            doc.setFontSize(7);
            doc.setFont("helvetica", "normal");
            const captionTruncated = caption.length > 28 ? caption.substring(0, 26) + '...' : caption;
            doc.text(captionTruncated, photoX + (photoWidth / 2), currentY + photoHeight + 8, { align: 'center' });
          }

          photoX += photoWidth + 5;
        }
      } catch (e) {
        console.error("No se pudo cargar la foto para el PDF", e);
      }
    }
    currentY += photoHeight + 15;
  }

  // Comprobar salto de página antes de firma
  if (currentY > 240) {
    doc.addPage();
    currentY = 20;
  }

  // ==========================================
  // FIRMA DEL CLIENTE
  // ==========================================
  if (wo.signatures && wo.signatures.length > 0) {
    const signature = wo.signatures[0]; // Tomamos la última o única
    
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("CONFORMIDAD DEL CLIENTE", 15, currentY);
    currentY += 8;

    try {
      const sigBase64 = await getBase64ImageFromUrl(signature.signature_url);
      if (sigBase64 && sigBase64.dataUrl) {
        // Ajustar el tamaño según el ratio para no deformar la firma
        let sigWidth = 60;
        let sigHeight = sigWidth / sigBase64.ratio;
        if (sigHeight > 30) {
          sigHeight = 30;
          sigWidth = sigHeight * sigBase64.ratio;
        }
        
        doc.addImage(sigBase64.dataUrl, 'PNG', 15, currentY, sigWidth, sigHeight);
      }
    } catch (e) {
      console.error("No se pudo cargar la firma para el PDF", e);
    }
    
    currentY += 35;
    
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`Firma: ${signature.signer_name}`, 15, currentY);
    doc.text(`Cargo: ${signature.signer_role || '-'}`, 15, currentY + 5);
    doc.text(`Fecha: ${formatDate(signature.signed_at)}`, 15, currentY + 10);
  }

  // ==========================================
  // FOOTER
  // ==========================================
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(
      `Generado por 4S Clima ERP - Página ${i} de ${pageCount}`,
      pageWidth / 2,
      doc.internal.pageSize.getHeight() - 10,
      { align: "center" }
    );
  }

  // Preparar para descarga
  const fileName = `Remito_${wo.order_number || wo.id.slice(0,5)}_${clientName.replace(/\s+/g, '_')}.pdf`;
  return savePDF(doc, fileName);
};

/**
 * Redirige la generacion de comprobante oficial AFIP / ARCA al motor unificado arcaInvoicePdf
 */
export const generateInvoicePDF = async (wo, customData) => {
  return generateArcaInvoicePDF(wo, customData);
};

/**
 * Genera el PDF del Recibo Oficial de Cobranza (Recibo X)
 */
export const generateReceiptPDF = async (receiptData) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header tipo AFIP / Comercial - Recibo X
  doc.setLineWidth(0.4);
  doc.rect(10, 10, pageWidth - 20, 45);
  doc.line(pageWidth / 2, 10, pageWidth / 2, 55);

  // Letra X en el medio
  doc.setFillColor(255, 255, 255);
  doc.rect((pageWidth / 2) - 8, 10, 16, 16, 'FD');
  doc.setFontSize(28);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text('X', pageWidth / 2, 21, { align: 'center' });

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('COD. 099', pageWidth / 2, 29, { align: 'center' });
  doc.setFontSize(6.5);
  doc.setFont('helvetica', 'normal');
  doc.text('DOCUMENTO NO VÁLIDO', pageWidth / 2, 33, { align: 'center' });
  doc.text('COMO FACTURA', pageWidth / 2, 36, { align: 'center' });

  // Datos Empresa (Izquierda)
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('4S CLIMA', 15, 22);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text('Razón Social: 4S CLIMA S.A.', 15, 30);
  doc.text('Domicilio Comercial: CABA', 15, 35);
  doc.text('Condición frente al IVA: Monotributista', 15, 40);

  // Datos Recibo (Derecha)
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('RECIBO DE COBRANZA', pageWidth / 2 + 10, 22);
  doc.setFontSize(10);
  const recNumber = receiptData.receiptNumber || '00000001';
  doc.text(`Comp. Nro: ${recNumber.startsWith('REC-') ? recNumber : `REC-${String(recNumber).padStart(8, '0')}`}`, pageWidth / 2 + 10, 30);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Fecha de Emisión: ${formatDate(receiptData.date || new Date())}`, pageWidth / 2 + 10, 36);
  doc.text('CUIT: 23477380719', pageWidth / 2 + 10, 41);
  doc.text('Ingresos Brutos: 23477380719', pageWidth / 2 + 10, 46);
  doc.text('Inicio de Actividades: 01/01/2023', pageWidth / 2 + 10, 51);

  // Datos del Cliente
  doc.rect(10, 58, pageWidth - 20, 25);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('CUIT / DNI:', 15, 66);
  doc.setFont('helvetica', 'normal');
  doc.text(receiptData.clientCuit || 'Consumidor Final', 45, 66);

  doc.setFont('helvetica', 'bold');
  doc.text('Condición frente al IVA:', 110, 66);
  doc.setFont('helvetica', 'normal');
  const cleanCuit = (receiptData.clientCuit || '').replace(/\D/g, '');
  doc.text(cleanCuit.length === 11 ? 'IVA Responsable Inscripto' : 'Consumidor Final', 155, 66);

  doc.setFont('helvetica', 'bold');
  doc.text('Razón Social:', 15, 73);
  doc.setFont('helvetica', 'normal');
  doc.text(receiptData.clientName || 'Cliente', 45, 73);

  doc.setFont('helvetica', 'bold');
  doc.text('Domicilio:', 15, 80);
  doc.setFont('helvetica', 'normal');
  doc.text(receiptData.clientAddress || 'Sin especificar', 45, 80);

  // Frase formal de recepción
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'italic');
  doc.text(
    `Recibimos la suma de $${(receiptData.totalAmount || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })} en concepto de pago según el siguiente detalle:`,
    10,
    91
  );

  // Tabla 1: Comprobantes / Facturas Imputadas
  const items = (receiptData.orders || []).map((o, idx) => {
    const compDesc = o.afip_voucher_number ? `Factura C N° ${o.afip_voucher_number}` : `OT ${o.order_number || o.id?.slice(0, 8)}`;
    const fecha = formatDate(o.completed_at || o.created_at || new Date());
    const tipo = WORK_ORDER_TYPE_LABELS[o.type] || o.type || 'Mantenimiento';
    const monto = Number(o.total_amount) || 0;
    return [
      String(idx + 1).padStart(2, '0'),
      compDesc,
      `OT ${o.order_number || '-'} — ${tipo}`,
      fecha,
      `$${monto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
    ];
  });

  autoTable(doc, {
    startY: 96,
    head: [['#', 'Comprobante Imputado', 'Detalle de Trabajo', 'Fecha', 'Importe Imputado']],
    body: items.length > 0 ? items : [['01', 'Cancelación de saldo pendiente', 'Servicios técnicos de climatización', formatDate(new Date()), `$${(receiptData.totalAmount || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`]],
    theme: 'grid',
    headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 45 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 25, halign: 'center' },
      4: { cellWidth: 35, halign: 'right' }
    }
  });

  let currentY = doc.lastAutoTable.finalY + 8;

  // Tabla 2: Medios de Pago y Valores
  const paymentRows = [
    ['Forma de Pago', receiptData.paymentMethod || 'Transferencia Bancaria'],
    ['Referencia / N° Transacción', receiptData.paymentReference || 'S/N'],
    ['Fecha de Acreditación', formatDate(receiptData.paymentDate || new Date())]
  ];
  if (receiptData.retentions && Number(receiptData.retentions) > 0) {
    paymentRows.push(['Retenciones Impositivas deducidas', `$${Number(receiptData.retentions).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`]);
  }
  if (receiptData.notes) {
    paymentRows.push(['Observaciones', receiptData.notes]);
  }

  autoTable(doc, {
    startY: currentY,
    head: [['Detalle del Pago / Medio de Cobro', 'Información']],
    body: paymentRows,
    theme: 'plain',
    headStyles: { fillColor: [229, 231, 235], textColor: [31, 41, 55], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2 },
    columnStyles: {
      0: { cellWidth: 65, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    }
  });

  currentY = doc.lastAutoTable.finalY + 12;

  // Cuadro Total Recibido
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(34, 197, 94);
  doc.rect(pageWidth - 95, currentY - 8, 85, 14, 'FD');

  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(22, 101, 52);
  doc.text(`TOTAL COBRADO: $${(receiptData.totalAmount || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, pageWidth - 15, currentY, { align: 'right' });
  doc.setTextColor(0, 0, 0);

  // Firma y Constancia Administrativa
  const signatureY = Math.max(currentY + 35, 240);
  doc.line(pageWidth - 75, signatureY, pageWidth - 15, signatureY);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('4S CLIMA S.A.', pageWidth - 45, signatureY + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Administración y Cobranzas', pageWidth - 45, signatureY + 9, { align: 'center' });

  const fileName = `Recibo_X_${recNumber}.pdf`;
  return savePDF(doc, fileName);
};

/**
 * Genera el Estado de Cuenta Corriente PDF de un Cliente
 */
export const generateAccountStatementPDF = async (client, statementData) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header 4S Clima
  doc.setFillColor(30, 41, 59);
  doc.rect(10, 10, pageWidth - 20, 24, 'F');
  
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('4S CLIMA S.A. — ESTADO DE CUENTA CORRIENTE', 15, 22);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Emitido el: ${formatDate(new Date())}`, pageWidth - 15, 22, { align: 'right' });
  doc.setTextColor(0, 0, 0);

  // Ficha del Cliente
  doc.rect(10, 38, pageWidth - 20, 24);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Cliente:', 15, 46);
  doc.setFont('helvetica', 'normal');
  doc.text(client.name || 'Cliente', 40, 46);

  doc.setFont('helvetica', 'bold');
  doc.text('CUIT:', 15, 52);
  doc.setFont('helvetica', 'normal');
  doc.text(client.cuit || 'Sin CUIT', 40, 52);

  doc.setFont('helvetica', 'bold');
  doc.text('Domicilio:', 110, 46);
  doc.setFont('helvetica', 'normal');
  doc.text(client.address || 'Sin especificar', 135, 46);

  doc.setFont('helvetica', 'bold');
  doc.text('Condición:', 110, 52);
  doc.setFont('helvetica', 'normal');
  doc.text('Cuenta Corriente Comercial', 135, 52);

  // Tabla de Movimientos
  const rows = (statementData.movements || []).map(m => [
    formatDate(m.date),
    m.voucherType,
    m.concept,
    m.debit > 0 ? `$${m.debit.toLocaleString('es-AR')}` : '-',
    m.credit > 0 ? `$${m.credit.toLocaleString('es-AR')}` : '-',
    `$${m.balance.toLocaleString('es-AR')}`
  ]);

  autoTable(doc, {
    startY: 68,
    head: [['Fecha', 'Comprobante', 'Detalle / Concepto', 'Debe (+)', 'Haber (-)', 'Saldo']],
    body: rows.length > 0 ? rows : [[formatDate(new Date()), '-', 'Sin movimientos registrados', '-', '-', '$0']],
    theme: 'grid',
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    columnStyles: {
      0: { cellWidth: 22, halign: 'center' },
      1: { cellWidth: 32 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 26, halign: 'right' },
      4: { cellWidth: 26, halign: 'right' },
      5: { cellWidth: 28, halign: 'right', fontStyle: 'bold' }
    }
  });

  const finalY = doc.lastAutoTable.finalY + 12;

  // Resumen Saldo Actual
  doc.setFillColor(statementData.currentDebt > 0 ? 254 : 240, statementData.currentDebt > 0 ? 242 : 253, statementData.currentDebt > 0 ? 242 : 244);
  doc.setDrawColor(statementData.currentDebt > 0 ? 239 : 34, statementData.currentDebt > 0 ? 68 : 197, statementData.currentDebt > 0 ? 68 : 94);
  doc.rect(pageWidth - 95, finalY - 8, 85, 14, 'FD');

  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(statementData.currentDebt > 0 ? 185 : 22, statementData.currentDebt > 0 ? 28 : 101, statementData.currentDebt > 0 ? 28 : 52);
  doc.text(`SALDO AL DÍA: $${(statementData.currentDebt || 0).toLocaleString('es-AR')}`, pageWidth - 15, finalY, { align: 'right' });
  doc.setTextColor(0, 0, 0);

  // Cuadro informativo con datos bancarios para facilitar cobranza
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text('Datos para transferencias bancarias:', 15, finalY + 18);
  doc.setFont('helvetica', 'bold');
  doc.text('Banco: Galicia  |  CUIT: 23-47738071-9  |  Alias: CLIMA.4S.ADMIN  |  CBU: 0070000000000000000000', 15, finalY + 23);

  const fileName = `Estado_Cuenta_${(client.name || 'Cliente').replace(/\s+/g, '_')}.pdf`;
  return savePDF(doc, fileName);
};

/**
 * Genera la grilla de etiquetas QR para activos/equipos con estándar industrial HVAC.
 * Utiliza corrección de errores nivel 'H' (30% de redundancia física ante polvo, rayones o calor),
 * alto contraste puro (#000000 sobre #FFFFFF), bordes de corte punteados y metadatos técnicos.
 *
 * @param {Array|Object} equipmentList - Lista de equipos o un único equipo a imprimir
 * @param {string} [clientName] - Nombre del cliente o planta para el encabezado/archivo
 */
export const generateEquipmentQRLabelsPDF = async (equipmentList, clientName = 'Equipos') => {
  const items = Array.isArray(equipmentList) ? equipmentList : [equipmentList];
  if (items.length === 0) {
    throw new Error('No hay equipos seleccionados para generar etiquetas QR.');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const marginLeft = 10;
  const marginTop = 12;
  const colGap = 6;
  const rowGap = 5;
  const labelWidth = 92;
  const labelHeight = 64;
  const labelsPerPage = 8; // 2 columnas x 4 filas

  const configuredUrl = import.meta.env?.VITE_PUBLIC_PORTAL_URL;
  const origin = configuredUrl && configuredUrl.trim()
    ? configuredUrl.trim().replace(/\/+$/, '')
    : typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://4s-clima.com';

  for (let i = 0; i < items.length; i++) {
    const eq = items[i];
    const indexOnPage = i % labelsPerPage;

    if (i > 0 && indexOnPage === 0) {
      doc.addPage();
    }

    const col = indexOnPage % 2;
    const row = Math.floor(indexOnPage / 2);

    const x = marginLeft + col * (labelWidth + colGap);
    const y = marginTop + row * (labelHeight + rowGap);

    // 1. Marco exterior con guías de corte industrial (línea punteada sobria)
    doc.setDrawColor(203, 213, 225); // slate-300
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([2, 2], 0);
    doc.rect(x, y, labelWidth, labelHeight);
    doc.setLineDashPattern([], 0); // restaurar patrón continuo

    // 2. Encabezado corporativo institucional (fondo oscuro elegante)
    doc.setFillColor(15, 23, 42); // slate-900
    doc.rect(x + 1.5, y + 1.5, labelWidth - 3, 7.5, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('4S CLIMA', x + 3.5, y + 6.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(203, 213, 225);
    doc.text('CONTROL INDUSTRIAL DE ACTIVOS', x + labelWidth - 3.5, y + 6.3, { align: 'right' });

    // 3. Generación de QR con ECC Nivel 'H' (High 30%)
    const token = (eq.qr_token || eq.id || '').toString().trim();
    const qrUrl = `${origin}/qr/${token}`;

    try {
      const qrDataUrl = await QRCode.toDataURL(qrUrl, {
        errorCorrectionLevel: 'H',
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      });

      // Dibujar QR a la izquierda (33mm x 33mm)
      doc.addImage(qrDataUrl, 'PNG', x + 3, y + 11.5, 33, 33);
    } catch (err) {
      console.error('Error generando QR para equipo:', eq.id, err);
      doc.setDrawColor(239, 68, 68);
      doc.rect(x + 3, y + 11.5, 33, 33);
      doc.setFontSize(6);
      doc.setTextColor(239, 68, 68);
      doc.text('ERROR QR', x + 10, y + 28);
    }

    // 4. Bloque técnico a la derecha del QR (desde x + 38)
    const rightX = x + 38;

    // Token destacado en tipografía tabular monoespaciada
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(token, rightX, y + 15.5);

    // Tipo de equipo y Marca / Modelo
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139); // slate-500
    doc.text('EQUIPO:', rightX, y + 19.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(15, 23, 42);
    const typeLabel = EQUIPMENT_TYPE_LABELS[eq.type] || eq.type || 'Climatizador';
    const brandModel = `${eq.brand || ''} ${eq.model || ''}`.trim() || 'S/D';
    const fullEquip = `${typeLabel} - ${brandModel}`;
    doc.text(fullEquip.length > 25 ? fullEquip.substring(0, 24) + '...' : fullEquip, rightX, y + 23);

    // Número de Serie
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text('N° DE SERIE:', rightX, y + 27);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(15, 23, 42);
    doc.text(eq.serial_number || 'SIN NÚMERO', rightX, y + 30.5);

    // Planta y Ubicación física
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(100, 116, 139);
    doc.text('UBICACIÓN EN PLANTA:', rightX, y + 33);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(15, 23, 42);
    const plantName = eq.plant?.name || clientName || 'Planta Principal';
    const maxContentWidth = labelWidth - 41; // 51 mm de ancho útil
    const plantLines = doc.splitTextToSize(plantName, maxContentWidth);
    doc.text(plantLines[0], rightX, y + 36.2);

    if (eq.location_description) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.setTextColor(71, 85, 105);
      const locLines = doc.splitTextToSize(eq.location_description, maxContentWidth);
      doc.text(locLines[0], rightX, y + 39.5);
    }

    // Estado Operativo con indicador industrial
    const status = eq.operational_status || 'operativo';
    const statusMap = {
      operativo: { label: 'OPERATIVO', r: 21, g: 128, b: 61 },
      con_observaciones: { label: 'OBSERVACIONES', r: 180, g: 83, b: 9 },
      fuera_de_servicio: { label: 'FUERA DE SERVICIO', r: 185, g: 28, b: 28 },
    };
    const stConfig = statusMap[status] || statusMap.operativo;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.setTextColor(stConfig.r, stConfig.g, stConfig.b);
    doc.text(`ESTADO: ${stConfig.label}`, rightX, y + 42.5);

    // 5. Pie sobrio institucional con call-to-action
    doc.setFillColor(248, 250, 252); // slate-50
    doc.rect(x + 1.5, y + 48.5, labelWidth - 3, 14, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(x + 1.5, y + 48.5, x + labelWidth - 1.5, y + 48.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(30, 41, 59);
    doc.text('HISTORIAL TÉCNICO Y SOLICITUD DE SERVICE', x + (labelWidth / 2), y + 54, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.2);
    doc.setTextColor(100, 116, 139);
    doc.text('Escanear con cámara para soporte técnico directo y trazabilidad', x + (labelWidth / 2), y + 58.5, { align: 'center' });
  }

  const cleanClient = (clientName || 'Equipos').replace(/[\s/\\:]+/g, '_');
  const fileName = `Etiquetas_QR_${cleanClient}.pdf`;
  return savePDF(doc, fileName);
};


/**
 * Genera el PDF del Recibo Oficial de Liquidación de Haberes y Servicios Técnicos
 * Integra cómputo de horas, obras / módulos de Walter y deducción de adelantos a cuenta.
 *
 * @param {Object} settlement - Registro de technician_settlements
 * @param {Object} technician - Usuario técnico (name, email)
 * @param {Array} items - Obras o ítems incluidos en la liquidación
 * @param {Array} advances - Adelantos deducidos en la liquidación
 * @returns {Promise<{ doc: jsPDF, fileName: string }>}
 */
export const generateSettlementPDF = async (settlement, technician = {}, items = [], advances = []) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // 1. Marco exterior sobrio
  doc.setLineWidth(0.4);
  doc.rect(10, 10, pageWidth - 20, 277);

  // 2. Cabecera Institucional
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(10, 10, pageWidth - 20, 24, 'F');

  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('4S CLIMA', 15, 20);

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text('INSTALACIONES Y MANTENIMIENTO TÉRMICO INDUSTRIAL', 15, 25);

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('RECIBO DE LIQUIDACIÓN DE SERVICIOS TÉCNICOS', pageWidth - 15, 20, { align: 'right' });

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);
  doc.text(`N°: ${settlement.settlement_number || 'LIQ-000000'}`, pageWidth - 15, 25, { align: 'right' });

  // 3. Ficha de Datos del Técnico y Período
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.rect(14, 38, pageWidth - 28, 24, 'FD');

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(8.5);

  // Columna Izquierda: Técnico
  doc.setFont('helvetica', 'bold');
  doc.text('TÉCNICO:', 18, 45);
  doc.setFont('helvetica', 'normal');
  doc.text(technician.name || 'Técnico 4S Clima', 42, 45);

  doc.setFont('helvetica', 'bold');
  doc.text('EMAIL / ID:', 18, 52);
  doc.setFont('helvetica', 'normal');
  doc.text(technician.email || '-', 42, 52);

  doc.setFont('helvetica', 'bold');
  doc.text('MODALIDAD:', 18, 57);
  doc.setFont('helvetica', 'normal');
  const modalLabel = settlement.settlement_type === 'mixed' ? 'Liquidación Mixta (Horas + Obras)' : (settlement.settlement_type === 'piecework' ? 'Pago por Obra' : 'Por Horas');
  doc.text(modalLabel, 42, 57);

  // Columna Derecha: Período y Fechas
  const startStr = settlement.period_start ? formatDate(settlement.period_start) : '-';
  const endStr = settlement.period_end ? formatDate(settlement.period_end) : '-';
  doc.setFont('helvetica', 'bold');
  doc.text('PERÍODO:', pageWidth / 2 + 10, 45);
  doc.setFont('helvetica', 'normal');
  doc.text(`${startStr} al ${endStr}`, pageWidth / 2 + 35, 45);

  doc.setFont('helvetica', 'bold');
  doc.text('FECHA EMISIÓN:', pageWidth / 2 + 10, 52);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDate(settlement.created_at || new Date()), pageWidth / 2 + 35, 52);

  doc.setFont('helvetica', 'bold');
  doc.text('ESTADO:', pageWidth / 2 + 10, 57);
  doc.setFont('helvetica', 'normal');
  const stText = settlement.status === 'paid' ? 'PAGADA' : (settlement.status === 'approved' ? 'APROBADA PENDIENTE PAGO' : 'BORRADOR');
  doc.text(stText, pageWidth / 2 + 35, 57);

  let currentY = 66;

  // 4. Tabla 1: Cómputo de Horas
  const hoursData = [];
  const regHs = Number(Number(settlement.total_regular_hours || 0).toFixed(2));
  const regRate = Number(settlement.hourly_rate_regular) || 0;
  const overHs = Number(Number(settlement.total_overtime_hours || 0).toFixed(2));
  const overRate = Number(settlement.hourly_rate_overtime) || 0;

  const regSubtotal = Math.round((regHs * regRate) * 100) / 100;
  const overSubtotal = Math.round((overHs * overRate) * 100) / 100;
  const hoursSubtotal = Math.round((regSubtotal + overSubtotal) * 100) / 100;

  if (regHs > 0 || regRate > 0) {
    hoursData.push([
      'Horas Ordinarias de Jornada',
      `${regHs.toFixed(2)} hs`,
      `$${regRate.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`,
      `$${regSubtotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
    ]);
  }
  if (overHs > 0 || overRate > 0) {
    hoursData.push([
      'Horas Extras (Cómputo >8/9 hs)',
      `${overHs.toFixed(2)} hs`,
      `$${overRate.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`,
      `$${overSubtotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
    ]);
  }

  if (hoursData.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('1. CÓMPUTO DE JORNADAS Y HORAS TRABAJADAS', 14, currentY + 3);

    autoTable(doc, {
      startY: currentY + 5,
      margin: { left: 14, right: 14 },
      head: [['Concepto', 'Cantidad', 'Valor / Hora', 'Subtotal']],
      body: hoursData,
      theme: 'grid',
      headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: {
        0: { cellWidth: 'auto' },
        1: { cellWidth: 30, halign: 'center' },
        2: { cellWidth: 35, halign: 'right' },
        3: { cellWidth: 35, halign: 'right', fontStyle: 'bold' }
      }
    });

    currentY = doc.lastAutoTable.finalY + 6;
  }

  // 5. Tabla 2: Obras y Módulos Walter (solo órdenes con pago por obra pactado > 0)
  const workItems = (Array.isArray(items) ? items : []).filter(
    (it) => (Number(it.amount || it.technician_payout) || 0) > 0
  );
  if (workItems.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('2. SERVICIOS Y OBRAS REALIZADAS (MÓDULOS WALTER / MANO DE OBRA)', 14, currentY + 3);

    const workData = workItems.map(it => [
      it.order_number || it.work_order_id?.slice(0, 8) || 'OT-4S',
      it.description || 'Mano de obra especializada',
      `$${(Number(it.amount || it.technician_payout) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
    ]);

    autoTable(doc, {
      startY: currentY + 5,
      margin: { left: 14, right: 14 },
      head: [['N° Orden', 'Descripción del Servicio / Obra', 'Mano de Obra']],
      body: workData,
      theme: 'grid',
      headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: {
        0: { cellWidth: 35 },
        1: { cellWidth: 'auto' },
        2: { cellWidth: 40, halign: 'right', fontStyle: 'bold' }
      }
    });

    currentY = doc.lastAutoTable.finalY + 6;
  }

  // 6. Tabla 3: Adelantos a Cuenta Deducidos
  const advList = Array.isArray(advances) && advances.length > 0 ? advances : [];
  if (advList.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(185, 28, 28);
    doc.text('3. DEDUCCIÓN DE ADELANTOS Y ANTICIPOS A CUENTA', 14, currentY + 3);

    const advData = advList.map(adv => [
      adv.advance_date ? formatDate(adv.advance_date) : '-',
      (adv.payment_method || 'Transferencia').toUpperCase(),
      adv.reference || adv.notes || 'Anticipo de haberes',
      `-$${(Number(adv.amount) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
    ]);

    autoTable(doc, {
      startY: currentY + 5,
      margin: { left: 14, right: 14 },
      head: [['Fecha', 'Medio de Pago', 'Comprobante / Detalle', 'Monto Deducido']],
      body: advData,
      theme: 'grid',
      headStyles: { fillColor: [153, 27, 27], textColor: [255, 255, 255], fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2.5 },
      columnStyles: {
        0: { cellWidth: 28, halign: 'center' },
        1: { cellWidth: 35 },
        2: { cellWidth: 'auto' },
        3: { cellWidth: 40, halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] }
      }
    });

    currentY = doc.lastAutoTable.finalY + 6;
  }

  // 7. Cuadro Consolidado de Totales
  const boxHeight = 28;
  const boxY = Math.min(currentY + 2, 230);
  doc.setFillColor(241, 245, 249);
  doc.rect(pageWidth - 95, boxY, 81, boxHeight, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.rect(pageWidth - 95, boxY, 81, boxHeight, 'D');

  const pieceworkSubtotal = settlement.piecework_subtotal != null ? Number(settlement.piecework_subtotal) : Math.round(workItems.reduce((acc, it) => acc + (Number(it.amount || it.technician_payout) || 0), 0) * 100) / 100;
  const advancesSubtotal = settlement.advances_subtotal != null ? Number(settlement.advances_subtotal) : Math.round(advList.reduce((acc, a) => acc + (Number(a.amount) || 0), 0) * 100) / 100;

  // Cuadratura matemática exacta: Total Bruto = Subtotal Horas + Subtotal Obras
  const grossTotal = settlement.gross_total != null ? Number(settlement.gross_total) : Math.round((hoursSubtotal + pieceworkSubtotal) * 100) / 100;
  const netTotal = settlement.net_total != null ? Number(settlement.net_total) : Math.round((grossTotal - advancesSubtotal) * 100) / 100;

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Total Bruto (Horas + Obras):', pageWidth - 90, boxY + 7);
  doc.setFont('helvetica', 'bold');
  doc.text(`$${grossTotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, pageWidth - 18, boxY + 7, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(185, 28, 28);
  doc.text('Menos Adelantos a Cuenta:', pageWidth - 90, boxY + 14);
  doc.setFont('helvetica', 'bold');
  doc.text(`-$${advancesSubtotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, pageWidth - 18, boxY + 14, { align: 'right' });

  doc.setLineWidth(0.3);
  doc.setDrawColor(203, 213, 225);
  doc.line(pageWidth - 92, boxY + 17, pageWidth - 18, boxY + 17);

  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL NETO A PERCIBIR:', pageWidth - 90, boxY + 23);
  doc.setTextColor(22, 101, 52); // green-800
  doc.text(`$${netTotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, pageWidth - 18, boxY + 23, { align: 'right' });

  // 8. Espacio de Firmas
  const signY = 262;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.4);
  doc.line(25, signY, 75, signY);
  doc.line(pageWidth - 75, signY, pageWidth - 25, signY);

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('FIRMA Y CONFORMIDAD DEL TÉCNICO', 50, signY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('Recibí conforme el importe neto', 50, signY + 8, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.text('4S CLIMA S.A.', pageWidth - 50, signY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('Administración / Liquidaciones', pageWidth - 50, signY + 8, { align: 'center' });

  const cleanTech = (technician.name || 'Tecnico').replace(/[\s/:]+/g, '_');
  const fileName = `Liquidacion_${settlement.settlement_number || '0001'}_${cleanTech}.pdf`;
  return savePDF(doc, fileName);
};

/**
 * Genera el documento PDF de Presupuesto / Cotización Comercial Membretada
 *
 * @param {Object} quote - Registro de public.quotes
 * @returns {Promise<{ doc: jsPDF, fileName: string }>}
 */
const formatMoneyAR = (value) => {
  const num = Number(value) || 0;
  return `$${num.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatLongDateAR = (input) => {
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) return formatDate(new Date());
  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const day = String(d.getDate()).padStart(2, '0');
  const month = months[d.getMonth()] || 'Enero';
  const year = d.getFullYear();
  return `${day} de ${month} de ${year}`;
};

const formatMonthYearAR = (input) => {
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) return 'Mes Vigente';
  const months = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  return `${months[d.getMonth()] || 'Enero'} ${d.getFullYear()}`;
};

const MAINTENANCE_ANNUAL_TASKS = [
  { item: '1', task: 'VERIFICACIÓN DEL ESTADO DE SUPERFICIES Y ASEO GENERAL DEL EQUIPO', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '2', task: 'LIMPIEZA DE LA BANDEJA DE CONDENSADO', freq: 'S', months: [1, 7] },
  { item: '3', task: 'VERIFICACIÓN DE ESTADO DE SERPENTINES, EVAPORADOR Y CONDENSADOR', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '4', task: 'LIMPIEZA FILTROS DE AIRE', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '5', task: 'HIDROLAVADO DE CONDENSADOR', freq: 'A', months: [1] },
  { item: '6', task: 'INSPECCIÓN DE RODAM. DE MOTORES Y VENTILADORES INYECCIÓN', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '7', task: 'MEDICIÓN Y REGISTRO DE LAS PRESIONES DE TRABAJO DEL REFRIGERANTE', freq: 'S', months: [1, 7] },
  { item: '8', task: 'MEDICIÓN Y REGISTRO TEMPERATURAS DEL AIRE DE INYECCIÓN, RETORNO Y SETPOINT', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '9', task: 'LUBRICACIÓN RODAMIENTOS DE LOS MOTORES ELÉCTRICOS Y VENT.', freq: 'T', months: [3, 6, 9, 12] },
  { item: '10', task: 'VERIFIC. MOVIMIENTO LIBRE MOTORES DE LOS VENTILADORES DE CONDENSACIÓN', freq: 'A', months: [1] },
  { item: '11', task: 'RECAMBIO BATERÍAS CR', freq: 'A', months: [1] },
  { item: '12', task: 'VERIFICACIÓN FUNCIONAMIENTO DISPOSITIVOS DE PROTECCIÓN DEL EQUIPO', freq: 'A', months: [1] },
  { item: '13', task: 'LIMPIEZA DE RODETES DE VENTILADORES', freq: 'A', months: [12] },
  { item: '14', task: 'MEDICIÓN Y REGISTRO DE CONSUMOS ELÉCTRICOS DE LOS MOTORES', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '15', task: 'REAPRIETE CONEX. ELÉC. PANEL DE FUERZA, CONTROL, MOTORES Y BORNERA COMPR.', freq: 'T', months: [3, 6, 9, 12] },
  { item: '16', task: 'RECAMBIO DE CORREA MOTOR VENTILADOR EVAPORADOR', freq: 'A', months: [12] },
  { item: '17', task: 'VERIFICACIÓN DE ESTADO Y RECAMBIO DE CAPACITORES', freq: 'A', months: [12] },
  { item: '18', task: 'LIMPIEZA DE BOMBAS DE DRENAJE Y VERIFICACIÓN DE CORRECTA MARCHA', freq: 'M', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  { item: '19', task: 'DESARME Y MANT. DE CONTACTORES ELÉC. DE PARTIDA COMPR. Y VENTIL.', freq: 'A', months: [12] },
  { item: '20', task: 'MEDICIÓN Y REGISTRO AISLACIÓN ELÉC. MOTORES DE COMPR. Y VEX Y VIN', freq: 'A', months: [12] },
];

/**
 * Propuesta Institucional Multipágina: Mantenimiento Preventivo Anual (Modelo 10-012-26)
 */
const generateMaintenanceAnnualPDF = async (quote, options = {}) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const logoData = await getBase64ImageFromUrl('/logopngremito.png');

  const marginX = 18;
  const contentW = pageWidth - marginX * 2;
  const topStart = 32;
  const bottomLimit = pageHeight - 32;
  let y = topStart;

  const ensureSpace = (needed = 12) => {
    if (y + needed > bottomLimit) {
      doc.addPage();
      y = topStart;
    }
  };

  const drawSectionHeading = (title) => {
    ensureSpace(14);
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(133, 123, 62); // tono oliva institucional
    doc.text(title, marginX, y);
    y += 2;
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 5;
  };

  const writeWrappedParagraph = (text, opts = {}) => {
    const fontSize = opts.fontSize || 9.2;
    const lineHeight = opts.lineHeight || 4.6;
    const style = opts.style || 'normal';
    const color = opts.color || [30, 41, 59];
    const indent = opts.indent || 0;
    const spacingAfter = opts.spacingAfter ?? 2.8;

    doc.setFont('helvetica', style);
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);

    const lines = doc.splitTextToSize(String(text || ''), contentW - indent);
    lines.forEach((line) => {
      ensureSpace(lineHeight + 1);
      doc.text(line, marginX + indent, y);
      y += lineHeight;
    });
    y += spacingAfter;
  };

  const formatEquipmentTypeLabel = (rawType) => {
    if (!rawType) return 'Equipo';
    if (EQUIPMENT_TYPE_LABELS[rawType]) return EQUIPMENT_TYPE_LABELS[rawType];
    const normalized = String(rawType).toLowerCase();
    if (EQUIPMENT_TYPE_LABELS[normalized]) return EQUIPMENT_TYPE_LABELS[normalized];
    return String(rawType)
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };

  const writeLabeledBullet = (label, body) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    const labelText = `${label} `;
    const fullText = `${labelText}${body}`;
    const lines = doc.splitTextToSize(fullText, contentW);
    const lineHeight = 4.6;

    if (lines.length <= 5) {
      ensureSpace(lines.length * lineHeight + 2);
    }

    lines.forEach((line, idx) => {
      ensureSpace(lineHeight + 1);
      if (idx === 0) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        const firstPart = line.slice(0, Math.min(line.length, labelText.length));
        const restPart = line.slice(firstPart.length);
        doc.text(firstPart, marginX, y);
        const offsetW = doc.getTextWidth(firstPart);
        if (restPart) {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(30, 41, 59);
          doc.text(restPart, marginX + offsetW, y);
        }
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(30, 41, 59);
        doc.text(line, marginX, y);
      }
      y += lineHeight;
    });
    y += 2.2;
  };

  // --- SECCIÓN 1: PORTADA / DESTINATARIO / MODALIDAD ---
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Buenos Aires, ${formatLongDateAR(quote.created_at || new Date())}.`, pageWidth - marginX, y, { align: 'right' });
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.text('Señores:', marginX, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(15, 23, 42);
  doc.text(`Nombre del Cliente: ${quote.client_name || 'Cliente Particular'}`, marginX, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(30, 41, 59);

  if (quote.client_cuit || quote.client_iva_condition) {
    const fiscalStr = [
      quote.client_cuit ? `CUIT: ${quote.client_cuit}` : null,
      quote.client_iva_condition ? `Cond. IVA: ${quote.client_iva_condition}` : null,
    ].filter(Boolean).join('   |   ');
    doc.text(fiscalStr, marginX, y);
    y += 4.8;
  }

  if (quote.client_address) {
    const addrLines = doc.splitTextToSize(`Domicilio: ${quote.client_address}`, contentW);
    addrLines.forEach((ln) => {
      doc.text(ln, marginX, y);
      y += 4.6;
    });
  }

  const contactParts = [
    quote.contact_name ? `Att. ${quote.contact_name}` : null,
    quote.client_phone ? `Tel: ${quote.client_phone}` : null,
    quote.client_email ? quote.client_email : null,
  ].filter(Boolean);
  if (contactParts.length > 0) {
    doc.text(contactParts.join(' · '), marginX, y);
    y += 4.8;
  }

  doc.setFont('helvetica', 'bold');
  doc.text('Propuesta Mantenimiento Preventivo Anual', marginX, y);
  if (quote.title && !String(quote.title).toLowerCase().includes('mantenimiento preventivo anual')) {
    y += 4.8;
    doc.setFont('helvetica', 'normal');
    doc.text(`Referencia: ${quote.title}`, marginX, y);
  }
  y += 3;
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, marginX + 45, y);
  y += 6;

  writeWrappedParagraph(
    'De acuerdo a lo solicitado cotizamos en un todo de acuerdo con el relevamiento realizado las tareas de mantenimiento anual preventivo:'
  );

  drawSectionHeading('MODALIDAD');

  writeWrappedParagraph(
    'Se adoptará la modalidad de mantenimiento preventivo programado ANUAL, con provisión de Mano de Obra total, herramientas, máquinas herramientas, movilidad y productos químicos para limpieza; contando con una dotación de 2 (dos) técnicos para el servicio, pareja compuesta por oficial y ayudante, desarrollando tareas de Lunes a Viernes de 9 a 18 hs. Sujeto a la planificación mensual y coordinación previa.'
  );
  writeWrappedParagraph(
    'La propuesta incluye 1 (una) Visita Mensual, la duración de las tareas estará de acuerdo a la programación anual de actividades y a la demanda de tiempo que corresponda a la tarea especificada.'
  );

  // Detalle de Sucursales y Equipos (desde Supabase plants/equipment o ítems cargados)
  const plants = Array.isArray(options.plants) ? options.plants : [];
  const equipmentList = Array.isArray(options.equipment) ? options.equipment : [];
  const quoteItems = Array.isArray(quote.items) ? quote.items : [];

  if (plants.length > 0 || equipmentList.length > 0) {
    const branchCount = plants.length || 1;
    writeWrappedParagraph(
      `Trabajamos sobre la cantidad de ${branchCount} ${branchCount === 1 ? 'sucursal / planta' : 'sucursales'}, totalizando ${equipmentList.length} equipo(s) de diversas capacidades, de acuerdo al siguiente detalle:`,
      { spacingAfter: 2 }
    );

    const eqByPlant = new Map();
    equipmentList.forEach((eq) => {
      const pid = eq.plant_id || '__sin_planta__';
      if (!eqByPlant.has(pid)) eqByPlant.set(pid, []);
      eqByPlant.get(pid).push(eq);
    });

    const branchRows = [];
    plants.forEach((p) => {
      const pEqs = eqByPlant.get(p.id) || [];
      const branchLabel = [p.name, p.address].filter(Boolean).join(' - ');
      if (pEqs.length === 0) {
        branchRows.push([branchLabel || 'Sucursal', 'Equipos según relevamiento técnico']);
      } else {
        // Agrupar equipos equivalentes dentro de la misma sucursal para claridad visual
        const grouped = new Map();
        pEqs.forEach((eq) => {
          const typeLabel = formatEquipmentTypeLabel(eq.type);
          const capStr = eq.capacity_btu
            ? `${Number(eq.capacity_btu).toLocaleString('es-AR')} FC/BTU`
            : (eq.capacity_tr_fg ? `${eq.capacity_tr_fg} TR/FG` : '');
          const modelStr = [eq.brand, eq.model].filter(Boolean).join(' ');
          const descKey = [typeLabel, modelStr, capStr].filter(Boolean).join(' · ');
          grouped.set(descKey, (grouped.get(descKey) || 0) + 1);
        });
        const detailLines = Array.from(grouped.entries()).map(
          ([desc, qty]) => `Cantidad ${qty} - ${desc}`
        );
        branchRows.push([branchLabel || 'Sucursal', detailLines.join('\n')]);
      }
    });

    if (eqByPlant.has('__sin_planta__')) {
      const orphanEqs = eqByPlant.get('__sin_planta__');
      branchRows.push([
        'Planta / Sede Principal',
        orphanEqs
          .map((eq) => {
            const typeLabel = formatEquipmentTypeLabel(eq.type);
            const capStr = eq.capacity_btu ? `${Number(eq.capacity_btu).toLocaleString('es-AR')} FC` : (eq.capacity_tr_fg ? `${eq.capacity_tr_fg} TR` : '');
            return [typeLabel, eq.brand, eq.model, capStr].filter(Boolean).join(' · ');
          })
          .join('\n')
      ]);
    }

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, top: topStart, bottom: 32 },
      head: [['Sucursal / Domicilio', 'Detalle de Equipos Relevados']],
      body: branchRows,
      theme: 'plain',
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8.2, cellPadding: 2.2, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 68, fontStyle: 'bold' },
        1: { cellWidth: 'auto' },
      },
    });
    y = doc.lastAutoTable.finalY + 4;
  } else if (quoteItems.length > 0) {
    writeWrappedParagraph(
      'Detalle de sucursales / alcance de equipos contemplados en el presente presupuesto:',
      { spacingAfter: 2 }
    );
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, top: topStart, bottom: 32 },
      head: [['Sucursal / Servicio Cotizado', 'Unidad', 'Cant.']],
      body: quoteItems.map((it) => [
        it.description || 'Servicio de mantenimiento',
        it.unit || 'unidad',
        String(it.quantity || 1),
      ]),
      theme: 'plain',
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8.2, cellPadding: 2, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 'auto', fontStyle: 'bold' },
        1: { cellWidth: 26, halign: 'center' },
        2: { cellWidth: 18, halign: 'center' },
      },
    });
    y = doc.lastAutoTable.finalY + 4;
  }

  writeWrappedParagraph(
    'De acuerdo al relevamiento realizado y al historial técnico de intervenciones, determinamos que el 80% de las fallas encontradas derivan de la falta de mantenimiento y limpieza de las unidades. Incluso en parques con promedio de uso de 3 a 5 años, se detectan fallas recurrentes por falta de limpieza de serpentinas, tanto en evaporadores como en condensadores.'
  );

  // --- SECCIÓN 2: JUSTIFICACIÓN ASHRAE Y METODOLOGÍA ---
  ensureSpace(45);
  writeWrappedParagraph(
    'Está comprobado por ensayos realizados en ASHRAE (American Society of Heating, Refrigerating and Air-Conditioned Engineers) que el correcto mantenimiento de equipos reduce consumos energéticos en promedios anuales de hasta el 25% (STD 90.1 versiones del 2007 a 2020) (Guideline 4-1993).'
  );
  writeWrappedParagraph(
    'Por otra parte se reduce notoriamente el riesgo de propagación de enfermedades tales como afecciones de vías respiratorias, legionelosis, etc. (STD 62.1 2007 a 2022) (Guideline 12-2000), mejorando notablemente los porcentajes de ausentismo anuales de los empleados y logrando los estándares de confort que promueven una mejor experiencia de compra y permanencia del cliente.'
  );

  drawSectionHeading('METODOLOGÍA');
  writeWrappedParagraph(
    'Se prevén realizar tareas de distinta complejidad y distintas especificidades, las tareas se dividirán en:',
    { spacingAfter: 2 }
  );
  ['TAREAS MENSUALES (M)', 'TAREAS TRIMESTRALES (T)', 'TAREAS SEMESTRALES (S)', 'TAREAS ANUALES (A)'].forEach((lvl) => {
    ensureSpace(5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(`• ${lvl}`, marginX + 2, y);
    y += 4.8;
  });
  y += 3;

  // --- SECCIÓN 3: MATRIZ ANUAL DE 20 TAREAS ---
  if (y > 95) {
    doc.addPage();
    y = topStart;
  }

  const matrixBody = MAINTENANCE_ANNUAL_TASKS.map((row) => {
    const monthCells = Array.from({ length: 12 }, (_, idx) => (row.months.includes(idx + 1) ? 'X' : ''));
    return [row.item, row.task, row.freq, ...monthCells];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14, top: topStart, bottom: 32 },
    head: [
      [
        { content: 'ITEM', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'ACTIVIDAD', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
        { content: 'FREC.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'MES', colSpan: 12, styles: { halign: 'center' } },
      ],
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
    ],
    body: matrixBody,
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 6.5,
      fontStyle: 'bold',
      lineColor: [71, 85, 105],
      lineWidth: 0.2,
    },
    styles: {
      fontSize: 6.2,
      cellPadding: 1.2,
      textColor: [15, 23, 42],
      lineColor: [100, 116, 139],
      lineWidth: 0.18,
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 'auto', halign: 'left' },
      2: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [3 + i, { cellWidth: 6.5, halign: 'center', fontStyle: 'bold' }])),
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index >= 3) {
        const freq = data.row.raw?.[2];
        const hasX = data.cell.raw === 'X';
        if (freq === 'M') {
          data.cell.styles.fillColor = [250, 204, 21]; // amarillo M
        } else {
          data.cell.styles.fillColor = [14, 165, 233]; // celeste/azul T/S/A
        }
        if (!hasX) {
          data.cell.text = [''];
        }
      }
    },
  });

  y = doc.lastAutoTable.finalY + 6;

  // --- CONDICIONES OPERATIVAS Y EMERGENCIAS ---
  writeLabeledBullet('HORARIOS:', 'Las tareas se realizarán de Lun a Vie de 9 a 18.00 hs.');
  writeLabeledBullet('SEGUIMIENTO:', 'Gestión, asignación y seguimiento de casos mediante nuestra aplicación móvil.');
  writeLabeledBullet(
    'DOTACIÓN:',
    'Las tareas de campo se realizarán por una pareja de técnicos (Oficial + Ayudante). Las tareas administrativas en nuestras oficinas se realizan por 1 (una) administrativa de servicios, apta para recibir y procesar los pedidos del cliente interno, generar reportes, presupuestos y la comunicación operativa.'
  );
  writeLabeledBullet('EQUIPAMIENTO:', 'Los técnicos contarán con Herramientas y Equipamiento necesario para desarrollar las tareas.');
  writeLabeledBullet(
    'PROGRAMA H&S:',
    'Nuestra empresa cuenta con un plan de H&S de tareas comunes y repetitivas, que será adaptado en caso de ser necesario a los diversos sitios a intervenir. En caso de presentarse la imposibilidad de realizar alguna tarea por riesgo de integridad física del personal, el evento será informado con el fin de realizar las mejoras necesarias.'
  );
  writeLabeledBullet(
    'ELEMENTOS DE PROTECCIÓN PERSONAL:',
    'El personal dispondrá del EPP requerido para cada intervención; en algún caso particular se dispondrá en el sitio de EPP para tareas puntuales como el caso de arnés de seguridad para tareas en altura o elementos específicos.'
  );
  writeLabeledBullet(
    'INSUMOS:',
    'La propuesta incluye la provisión de los productos químicos para las tareas de limpieza y lavado de las unidades, de acuerdo al cronograma de tareas.'
  );
  writeLabeledBullet(
    'CONSUMIBLES:',
    'Elementos tales como gases refrigerantes, repuestos, filtros descartables, correas, capacitores y materiales consumibles necesarios para realizar las tareas de mantenimiento NO están INCLUIDOS en el presente. En estos casos proveeremos una lista de precios guía de materiales consumibles para conocimiento del cliente.'
  );
  writeLabeledBullet(
    'TRABAJOS ADICIONALES:',
    'De los reportes de visita mensual se pueden desprender tareas específicas que no están incluidas en el presente; estas tareas se cotizarán oportunamente y se entregará una lista de precios guía para tareas comunes con precios diferenciales por realizarse bajo el contexto de un contrato de mantenimiento.'
  );
  writeLabeledBullet(
    'EMERGENCIAS:',
    'El presente incluye 1 (una) visita de emergencia anual SIN CARGO. Se definen como emergencias las fallas derivadas de problemas termomecánicos o electrónicos de los equipos, no contándose dentro de estas visitas problemas derivados de mala operación del cliente interno ni problemas ajenos al equipo (provisión de Energía Eléctrica y/o Gas Natural), en cuyo caso la visita tendrá costo. Las visitas de emergencia extras a las incluidas se cuantificarán en horas hombre y materiales utilizados, ajustándose con el índice CAC para materiales y mano de obra, con variaciones de costo por trabajos fuera de horario, días no laborables o feriados. Las emergencias se atenderán de Lun a Vie de 9.00 a 18.00 hs y Sáb de 9.00 a 13.00 hs dentro del plazo de 24/48 hs de recibido el llamado.'
  );

  // --- SECCIÓN 4: PROPUESTA COMERCIAL, FORMA DE PAGO, PLAZO Y EXCLUSIONES ---
  drawSectionHeading('PROPUESTA COMERCIAL');

  const subtotal = Number(quote.subtotal) || 0;
  const ivaRate = Number(quote.iva_rate) || 0;
  const total = Number(quote.total) || subtotal;
  const ivaTxt = ivaRate > 0 ? `+ IVA (${ivaRate}%) mensuales (Total con IVA: ${formatMoneyAR(total)})` : 'mensuales (IVA incluido / exento)';

  writeWrappedParagraph(
    `Por las tareas mensuales enumeradas, cotizamos ${formatMoneyAR(subtotal)} ${ivaTxt}.`
  );

  if (quoteItems.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, top: topStart, bottom: 32 },
      head: [['Descripción', 'Cant.', 'P. Unit.', '% Dto.', 'Subtotal Neto']],
      body: quoteItems.map((it) => {
        const q = Number(it.quantity) || 1;
        const p = Number(it.unit_price) || 0;
        const d = Math.max(0, Math.min(100, Number(it.discount_pct) || 0));
        const sub = it.subtotal !== undefined && it.subtotal !== null ? Number(it.subtotal) : roundCurrency(q * p * (1 - d / 100));
        return [
          it.description || 'Abono mensual de mantenimiento preventivo',
          `${q} ${it.unit || 'u.'}`,
          formatMoneyAR(p),
          `${d.toFixed(2)}%`,
          formatMoneyAR(sub),
        ];
      }),
      theme: 'grid',
      headStyles: { fillColor: [219, 234, 254], textColor: [15, 23, 42], fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 7.8, cellPadding: 2, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 'auto' },
        1: { cellWidth: 22, halign: 'center' },
        2: { cellWidth: 28, halign: 'right' },
        3: { cellWidth: 16, halign: 'right' },
        4: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
      },
    });
    y = doc.lastAutoTable.finalY + 5;
  }

  writeWrappedParagraph(
    'El acuerdo contempla una vigencia anual por período de servicio, contabilizando 12 meses de corrido a partir de la fecha de inicio, independiente del año calendario.'
  );

  drawSectionHeading('FORMA DE PAGO');
  const dollarVal = Number(quote.dollar_reference) || 0;
  const dollarPhrase = dollarVal > 0
    ? `Tomando como valor de referencia de ajustes el Dólar tipo vendedor Banco Nación a $${dollarVal.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /U$D.`
    : 'Tomando como valor de referencia de ajustes el Dólar tipo vendedor Banco Nación vigente al cierre de la emisión.';
  const ipcMonth = formatMonthYearAR(quote.created_at || new Date());

  writeWrappedParagraph('El abono se pagará de manera mensual a mes adelantado 7 días ff.');
  writeWrappedParagraph(`El abono tiene su valor en Pesos Argentinos. ${dollarPhrase}`);
  writeWrappedParagraph(
    `Los ajustes se realizan mensualmente considerando el índice de referencia IPC, tomando como referencia de inicio el valor IPC ${ipcMonth} para la mano de obra. En caso de que la cotización del dólar oficial tenga variaciones en su cotización (+3%) en el transcurso del contrato, se deberá ajustar el presente, dado que estas variaciones impactan de manera directa sobre los valores de inflación.`
  );
  writeWrappedParagraph(
    'El presente presupuesto se recotiza semestralmente de acuerdo a la evolución del índice inflacionario; en caso de que se produzca un gap superior al 7% del índice de ajuste (IPC), se recotizará el presente.'
  );

  if (quote.notes && String(quote.notes).trim()) {
    drawSectionHeading('OBSERVACIONES PARTICULARES');
    String(quote.notes)
      .replace(/\r\n/g, '\n')
      .split('\n')
      .forEach((paragraph) => {
        if (!paragraph.trim()) {
          y += 2;
        } else {
          writeWrappedParagraph(paragraph.trim(), { spacingAfter: 2 });
        }
      });
  }

  drawSectionHeading('PLAZO DE INICIO');
  writeWrappedParagraph(
    'El período de implementación de los servicios podrá estar disponible a partir de los 5/10 días hábiles de contratado el servicio.'
  );

  drawSectionHeading('EXCLUSIONES');
  const exclusions = [
    '- Provisión de repuestos y/o reparaciones que no sean las explícitamente indicadas.',
    '- Retiro de frentes decorativos, mobiliario, cartelería y señalética, estructuras, etc., para tener acceso de trabajo a unidades evaporadoras y condensadoras.',
    '- Identificación de llaves termomagnéticas de cada uno de los equipos, para realizar cortes de energía en el tiempo que se realizan las tareas.',
    '- Provisión de gas refrigerante, en caso de ser necesario.',
    '- Ayuda de gremios, tareas de albañilería, electricidad, carpintería, pintura y decoración.',
    '- Lugar de acopio seguro de materiales en sitios.',
    'Todo otro ítem no debidamente especificado en el presente presupuesto.',
  ];
  exclusions.forEach((ex) => writeWrappedParagraph(ex, { spacingAfter: 1.5 }));

  drawSectionHeading('VALIDEZ DE LA OFERTA');
  const validStr = quote.valid_until
    ? `10 días / hasta el ${formatDate(quote.valid_until)} (vencida esta fecha se realizará una nueva tasación del presupuesto).`
    : '10 días (vencida esta fecha se realizará una nueva tasación del presupuesto).';
  writeWrappedParagraph(validStr, { spacingAfter: 8 });

  // Firma institucional
  ensureSpace(22);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(marginX, y + 6, marginX + 64, y + 6);
  doc.line(pageWidth - marginX - 64, y + 6, pageWidth - marginX, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('4S CLIMA - SILVA WALTER JORGE', marginX + 32, y + 11, { align: 'center' });
  doc.text('CONFORMIDAD DEL CLIENTE', pageWidth - marginX - 32, y + 11, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('División Mantenimiento y Climatización', marginX + 32, y + 15, { align: 'center' });
  doc.text('Firma, Aclaración y Fecha', pageWidth - marginX - 32, y + 15, { align: 'center' });

  // --- CROMO EN TODAS LAS PÁGINAS (Encabezado y Pie Institucional 4S Clima / Carrier) ---
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);

    // Encabezado superior
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`PRESUPUESTO N°: ${quote.quote_number || '10-012-26'}`, marginX, 16);

    if (logoData?.dataUrl) {
      const logoH = 16;
      const logoW = Math.min(24, logoH * (logoData.ratio || 1));
      doc.addImage(logoData.dataUrl, 'PNG', pageWidth - marginX - logoW, 9, logoW, logoH);
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(51, 65, 85);
      doc.text('4S CLIMA', pageWidth - marginX, 16, { align: 'right' });
    }

    // Pie de página institucional
    const footerY = pageHeight - 22;
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.7);
    doc.line(74, footerY - 3, pageWidth - marginX, footerY - 3);

    // Distintivo Carrier - Turn to the experts
    doc.setFillColor(29, 78, 216);
    doc.roundedRect(marginX, footerY - 1, 22, 6.5, 3, 3, 'F');
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('Carrier', marginX + 11, footerY + 3.4, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(37, 99, 235);
    doc.text('Turn to the experts', marginX + 11, footerY + 8.5, { align: 'center' });

    // Recuadro Dirección Central
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.35);
    doc.rect(74, footerY, pageWidth - marginX - 74, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text('Av. Córdoba 1432 8B - CABA - Buenos Aires - ARG', 78, footerY + 7.2);

    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - marginX, pageHeight - 5, { align: 'right' });
  }

  const cleanNumber = (quote.quote_number || 'PRES-ANUAL').replace(/[\s/\\:]+/g, '_');
  const cleanClient = (quote.client_name || 'Cliente').replace(/[\s/\\:]+/g, '_');
  const fileName = `Propuesta_Mantenimiento_Anual_${cleanNumber}_${cleanClient}.pdf`;
  return savePDF(doc, fileName);
};

export const generateQuotePDF = async (quote, options = {}) => {
  if (quote?.template_type === 'maintenance_annual') {
    return generateMaintenanceAnnualPDF(quote, options);
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const logoData = await getBase64ImageFromUrl('/logopngremito.png');

  const marginX = 14;
  const contentW = pageWidth - marginX * 2;

  // 1. Cabecera Oficial 4S Clima (Alineada a Modelos Reales 314 y 315)
  let leftY = 14;
  if (logoData?.dataUrl) {
    const logoH = 18;
    const logoW = Math.min(26, logoH * (logoData.ratio || 1));
    doc.addImage(logoData.dataUrl, 'PNG', marginX, leftY, logoW, logoH);
    leftY += logoH + 5;
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(51, 65, 85);
    doc.text('4S CLIMA', marginX, leftY + 8);
    leftY += 16;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('Silva Walter Jorge', marginX, leftY);

  leftY += 4.6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  doc.text('Responsable Inscripto', marginX, leftY);

  leftY += 4.6;
  const issuerAddrLines = doc.splitTextToSize(
    'Vuelta De Obligado 3199 P13 D27, Capital Federal, CABA, Argentina',
    90
  );
  issuerAddrLines.forEach((ln) => {
    doc.text(ln, marginX, leftY);
    leftY += 4.2;
  });

  // Columna derecha: PRESUPUESTO + Datos Fiscales del Emisor
  const metaLabelX = pageWidth - marginX - 58;
  const metaValX = pageWidth - marginX - 30;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('PRESUPUESTO', metaLabelX, 20);

  const metaRows = [
    ['Número:', String(quote.quote_number || 'PRES-0000')],
    ['Fecha:', formatDate(quote.created_at || new Date())],
    ['CUIT:', '20-22434754-6'],
    ['Ing. Brutos:', '20224347546'],
    ['Inicio Act.:', '01/03/2022'],
  ];

  let rightMetaY = 28;
  doc.setFontSize(8.8);
  metaRows.forEach(([lbl, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(lbl, metaLabelX, rightMetaY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(val, metaValX, rightMetaY);
    rightMetaY += 4.5;
  });

  // Línea separadora bajo cabecera
  let currentY = Math.max(leftY, rightMetaY) + 3;
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.35);
  doc.line(marginX, currentY, pageWidth - marginX, currentY);
  currentY += 5.5;

  // 2. Bloque de Datos Fiscales del Cliente
  const printWrappedField = (label, value, x, startY, labelW, maxValW) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(label, x, startY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(String(value || '-'), Math.max(20, maxValW));
    let ly = startY;
    lines.forEach((ln) => {
      doc.text(ln, x + labelW, ly);
      ly += 4.3;
    });
    return ly;
  };

  let cliLeftY = currentY;
  cliLeftY = printWrappedField('Sr. (es):', quote.client_name || 'Cliente Particular', marginX, cliLeftY, 21, 78);
  cliLeftY += 1;
  cliLeftY = printWrappedField('Domicilio:', quote.client_address || '-', marginX, cliLeftY, 21, 78);

  if (quote.client_phone || quote.client_email) {
    cliLeftY += 1;
    const contactVal = [
      quote.client_phone ? `Tel: ${quote.client_phone}` : null,
      quote.client_email ? quote.client_email : null,
    ].filter(Boolean).join(' · ');
    cliLeftY = printWrappedField('Contacto:', contactVal, marginX, cliLeftY, 21, 78);
  }

  let cliRightY = currentY;
  const rightColX = pageWidth / 2 + 12;
  cliRightY = printWrappedField('CUIT:', quote.client_cuit || '-', rightColX, cliRightY, 21, 56);
  cliRightY += 1;
  cliRightY = printWrappedField(
    'Cond. IVA:',
    quote.client_iva_condition || 'Responsable Inscripto',
    rightColX,
    cliRightY,
    21,
    56
  );

  currentY = Math.max(cliLeftY, cliRightY) + 2.5;
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.35);
  doc.line(marginX, currentY, pageWidth - marginX, currentY);
  currentY += 5;

  // 3. Franja Moneda y Fecha de Vencimiento (+ Referencia/Dólar)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Moneda:', marginX, currentY);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 41, 59);
  const dollarSuffix = Number(quote.dollar_reference) > 0
    ? ` (Dólar BNA: $${Number(quote.dollar_reference).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
    : '';
  doc.text(`Pesos Argentinos${dollarSuffix}`, marginX + 18, currentY);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Fecha Vto.:', rightColX, currentY);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(30, 41, 59);
  doc.text(quote.valid_until ? formatDate(quote.valid_until) : '-', rightColX + 21, currentY);

  currentY += 5;
  if (quote.title) {
    const typeLabel = WORK_ORDER_TYPE_LABELS[quote.work_order_type] || quote.work_order_type || '';
    const refText = typeLabel ? `${quote.title} (${typeLabel})` : quote.title;
    currentY = printWrappedField('Referencia:', refText, marginX, currentY, 22, contentW - 22);
    currentY += 1;
  }

  // 4. Tabla de Ítems / Materiales / Servicios (con columna % Dto., sin precios de costo internos)
  const items = Array.isArray(quote.items) ? quote.items : [];
  const tableData = items.map((it, idx) => {
    const qty = Number(it.quantity) || 1;
    const unitPrice = Number(it.unit_price) || 0;
    const discountPct = Math.max(0, Math.min(100, Number(it.discount_pct) || 0));
    const rowSubtotal =
      it.subtotal !== undefined && it.subtotal !== null && it.subtotal !== ''
        ? Number(it.subtotal)
        : roundCurrency(qty * unitPrice * (1 - discountPct / 100));

    return [
      String(idx + 1),
      it.description || 'Ítem sin descripción',
      it.unit || 'u.',
      qty.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      formatMoneyAR(unitPrice),
      `${discountPct.toFixed(2)}%`,
      formatMoneyAR(rowSubtotal),
    ];
  });

  if (tableData.length === 0) {
    tableData.push([
      '1',
      quote.title || 'Servicio técnico especializado',
      'unidad',
      '1,00',
      formatMoneyAR(quote.subtotal || 0),
      '0.00%',
      formatMoneyAR(quote.subtotal || 0),
    ]);
  }

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX, top: 16, bottom: 20 },
    head: [[
      { content: '#', styles: { halign: 'center' } },
      { content: 'Descripción / Servicio', styles: { halign: 'left' } },
      { content: 'Unidad', styles: { halign: 'center' } },
      { content: 'Cant.', styles: { halign: 'right' } },
      { content: 'Precio', styles: { halign: 'right' } },
      { content: '% Dto.', styles: { halign: 'right' } },
      { content: 'Importe', styles: { halign: 'right' } },
    ]],
    body: tableData,
    theme: 'plain',
    headStyles: {
      fillColor: [219, 234, 254], // celeste institucional 314/315
      textColor: [15, 23, 42],
      fontSize: 8.2,
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: { bottom: 0.25 },
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 'auto', halign: 'left' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 15, halign: 'right' },
      4: { cellWidth: 27, halign: 'right' },
      5: { cellWidth: 16, halign: 'right' },
      6: { cellWidth: 29, halign: 'right', fontStyle: 'bold' },
    },
  });

  currentY = doc.lastAutoTable.finalY + 7;

  // 5. Observaciones / Condiciones Multilínea REAL (Con salto automático de página)
  if (quote.notes && String(quote.notes).trim()) {
    const rawParagraphs = String(quote.notes).replace(/\r\n/g, '\n').split('\n');
    const wrappedLines = [];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const notesTextMaxW = contentW - 8;

    rawParagraphs.forEach((p) => {
      if (!p.trim()) {
        wrappedLines.push('');
      } else {
        const splitP = doc.splitTextToSize(p, notesTextMaxW);
        splitP.forEach((l) => wrappedLines.push(l));
      }
    });

    const lineH = 4.3;
    const bottomSafe = pageHeight - 24;

    if (currentY + 14 > bottomSafe) {
      doc.addPage();
      currentY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text('Observaciones:', marginX, currentY);
    currentY += 3;

    let idx = 0;
    while (idx < wrappedLines.length) {
      const availH = bottomSafe - currentY - 6;
      const linesFit = Math.max(1, Math.floor(availH / lineH));
      const slice = wrappedLines.slice(idx, idx + linesFit);
      const boxH = slice.length * lineH + 5;

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, currentY, contentW, boxH, 1.5, 1.5, 'FD');

      let lineY = currentY + 4.8;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      slice.forEach((ln) => {
        if (ln) doc.text(ln, marginX + 4, lineY);
        lineY += lineH;
      });

      currentY += boxH + 4;
      idx += slice.length;

      if (idx < wrappedLines.length) {
        doc.addPage();
        currentY = 18;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(71, 85, 105);
        doc.text('Observaciones (continuación):', marginX, currentY);
        currentY += 3;
      }
    }
  }

  // 6. Franja de Totales (Bruto / Impuestos / Total al estilo 314-315)
  const subtotal = Number(quote.subtotal) || 0;
  const ivaRate = Number(quote.iva_rate) || 0;
  const ivaAmount = ivaRate > 0 ? Number(quote.iva_amount ?? roundCurrency(subtotal * (ivaRate / 100))) : 0;
  const total = Number(quote.total) || roundCurrency(subtotal + ivaAmount);

  const totalsBarH = 11;
  if (currentY + totalsBarH + 22 > pageHeight - 16) {
    doc.addPage();
    currentY = 20;
  } else {
    currentY = Math.max(currentY + 4, 218);
    if (currentY + totalsBarH + 22 > pageHeight - 16) {
      doc.addPage();
      currentY = 20;
    }
  }

  doc.setFillColor(219, 234, 254);
  doc.roundedRect(marginX, currentY, contentW, totalsBarH, 2.5, 2.5, 'F');

  const barTextY = currentY + 7;
  doc.setFontSize(9);

  if (ivaRate > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Bruto:', marginX + 4, barTextY);
    doc.setFont('helvetica', 'normal');
    doc.text(formatMoneyAR(subtotal), marginX + 16, barTextY);

    doc.setFont('helvetica', 'bold');
    doc.text(`Impuestos (IVA ${ivaRate}%):`, marginX + contentW * 0.42, barTextY);
    doc.setFont('helvetica', 'normal');
    doc.text(formatMoneyAR(ivaAmount), marginX + contentW * 0.42 + 37, barTextY);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Subtotal Neto:', marginX + 4, barTextY);
    doc.setFont('helvetica', 'normal');
    doc.text(formatMoneyAR(subtotal), marginX + 29, barTextY);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Total:   ${formatMoneyAR(total)}`, pageWidth - marginX - 4, barTextY, { align: 'right' });

  // 7. Espacio de Firmas
  const signY = currentY + totalsBarH + 18;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.line(25, signY, 75, signY);
  doc.line(pageWidth - 75, signY, pageWidth - 25, signY);

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('4S CLIMA - SILVA WALTER JORGE', 50, signY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('Área Técnica y Comercial', 50, signY + 8, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.text('CONFORMIDAD DEL CLIENTE', pageWidth - 50, signY + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text('Firma, Aclaración y Sello', pageWidth - 50, signY + 8, { align: 'center' });

  // Numeración de páginas
  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(totalPages > 1 ? `Página ${i} de ${totalPages}` : 'Página 1', pageWidth - marginX, pageHeight - 8, { align: 'right' });
  }

  const cleanNumber = (quote.quote_number || 'PRES-0001').replace(/[\s/\\:]+/g, '_');
  const cleanClient = (quote.client_name || 'Cliente').replace(/[\s/\\:]+/g, '_');
  const fileName = `Presupuesto_${cleanNumber}_${cleanClient}.pdf`;
  return savePDF(doc, fileName);
};
