import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  FileText, Plus, Search, Filter, Download, MessageCircle,
  ArrowRight, CheckCircle2, Clock, XCircle, AlertTriangle,
  Building2, Phone, Mail, Calendar, Trash2, Edit3, Eye,
  ChevronDown, Layers, DollarSign, TrendingUp, Sparkles, X, Check,
  Package, Percent, Lock
} from 'lucide-react';
import { supabase } from '@4s-clima/shared/supabase';
import { formatDate, formatCurrency, roundCurrency, getArgentinaDate } from '@4s-clima/shared/utils';
import {
  WORK_ORDER_TYPES,
  WORK_ORDER_TYPE_LABELS,
  DEFAULT_PRICING_PARAMETERS,
  buildMaterialsCatalog,
  findSuggestedPrice,
} from '@4s-clima/shared';
import { generateQuotePDF, openAndDownloadPDF } from '../services/pdfService';
import { useAdminAuth } from '../App';
import Swal from 'sweetalert2';

export const QUOTE_STATUS = {
  DRAFT: 'draft',
  SENT: 'sent',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  EXPIRED: 'expired',
  CONVERTED: 'converted',
};

export const QUOTE_STATUS_LABELS = {
  draft: 'Borrador',
  sent: 'Enviado',
  approved: 'Aprobado',
  rejected: 'Rechazado',
  expired: 'Vencido',
  converted: 'Convertido en OT',
};

export const QUOTE_STATUS_COLORS = {
  draft: {
    bg: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    dot: 'bg-slate-400',
  },
  sent: {
    bg: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800',
    dot: 'bg-blue-500',
  },
  approved: {
    bg: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    dot: 'bg-emerald-500',
  },
  rejected: {
    bg: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800',
    dot: 'bg-rose-500',
  },
  expired: {
    bg: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    dot: 'bg-amber-500',
  },
  converted: {
    bg: 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200 dark:border-purple-800',
    dot: 'bg-purple-500',
  },
};

export const QUOTE_TEMPLATES = {
  standard: {
    id: 'standard',
    label: 'Puntual / Correctivo',
    shortLabel: 'Puntual (315)',
    subtitle: 'Modelo 315 · Validez 2 días',
    validityDays: 2,
    defaultWorkOrderType: 'corrective',
  },
  obra: {
    id: 'obra',
    label: 'Obra / Certificación',
    shortLabel: 'Obra (314)',
    subtitle: 'Modelo 314 · Acopio 50% y reajuste',
    validityDays: 2,
    defaultWorkOrderType: 'obra',
  },
  maintenance_annual: {
    id: 'maintenance_annual',
    label: 'Mantenimiento Preventivo Anual',
    shortLabel: 'Mant. Anual (10-012-26)',
    subtitle: 'Propuesta 10-012-26 · Multipágina',
    validityDays: 10,
    defaultWorkOrderType: 'preventive',
  },
};

export const IVA_CONDITIONS = [
  'Responsable Inscripto',
  'Exento',
  'Monotributo',
  'Consumidor Final',
];

const addDaysArgentina = (days) => {
  const todayStr = getArgentinaDate();
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + Number(days || 0)));
  return dt.toISOString().split('T')[0];
};

const formatDollarToken = (dollarRef) => {
  const n = Number(dollarRef);
  if (!Number.isNaN(n) && n > 0) {
    return `$${n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  return '$[DOLAR]';
};

const buildObraTemplateNotes = (dollarRef) => {
  const dollarText = formatDollarToken(dollarRef);
  return (
    `FORMA DE PAGO en certificaciones quincenales, materiales y mano de obra: 50% como acopio de materiales. (Se toma como valor dólar Referencia tipo vendedor Banco Nación a ${dollarText}/USD).\n` +
    `NOTA: En caso de fuerza mayor derivada de cambios abruptos (+5%) en los índices del IPC, se renegociará la presente, así como en caso de que la cotización del dólar oficial tenga variaciones en su cotización (+3%) en el transcurso de la obra, se deberá ajustar la componente en dólares (materiales tales como chapa galvanizada, cobre, aislaciones, rejas y difusores).`
  );
};

const calcItemSubtotal = (quantity, unitPrice, discountPct) => {
  const q = Math.max(0, parseFloat(quantity) || 0);
  const p = Math.max(0, parseFloat(unitPrice) || 0);
  const d = Math.max(0, Math.min(100, parseFloat(discountPct) || 0));
  return roundCurrency(q * p * (1 - d / 100));
};

export default function QuotesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile } = useAdminAuth();
  const isAdmin = profile?.role === 'admin' || profile?.role === 'owner';

  const [quotes, setQuotes] = useState([]);
  const [clients, setClients] = useState([]);
  const [leads, setLeads] = useState([]);
  const [pricingParams, setPricingParams] = useState(DEFAULT_PRICING_PARAMETERS);
  const [catalogOverrides, setCatalogOverrides] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Modal Crear / Editar
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingQuoteId, setEditingQuoteId] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Buscador de Catálogo Extras y Margen Global en Modal
  const [catalogQuery, setCatalogQuery] = useState('');
  const [isCatalogDropdownOpen, setIsCatalogDropdownOpen] = useState(false);
  const [globalMarginPct, setGlobalMarginPct] = useState('40');
  const catalogDropdownRef = useRef(null);
  const prefilledOrderRef = useRef(null);

  // Menú flotante de estado comercial en tabla (evita recorte por overflow de tabla)
  const [statusMenuState, setStatusMenuState] = useState(null);
  const statusMenuRef = useRef(null);

  // Form State
  const [sourceType, setSourceType] = useState('client'); // 'client' | 'lead' | 'manual'
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientCuit, setClientCuit] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [clientIvaCondition, setClientIvaCondition] = useState('Responsable Inscripto');
  const [templateType, setTemplateType] = useState('standard');
  const [dollarReference, setDollarReference] = useState('');
  const [title, setTitle] = useState('');
  const [workOrderType, setWorkOrderType] = useState('corrective');
  const [validUntil, setValidUntil] = useState(() => addDaysArgentina(2));
  const [notes, setNotes] = useState('');
  const [ivaRate, setIvaRate] = useState(21);
  const [items, setItems] = useState([
    { id: 1, description: '', unit: 'unidad', quantity: 1, cost_price: '', unit_price: '', discount_pct: 0, subtotal: 0 }
  ]);

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const handleClickOutside = (ev) => {
      if (catalogDropdownRef.current && !catalogDropdownRef.current.contains(ev.target)) {
        setIsCatalogDropdownOpen(false);
      }
      if (
        statusMenuRef.current &&
        !statusMenuRef.current.contains(ev.target) &&
        !ev.target.closest?.('[data-status-menu-trigger]')
      ) {
        setStatusMenuState(null);
      }
    };
    const handleKeyDown = (ev) => {
      if (ev.key === 'Escape') setStatusMenuState(null);
    };
    const handleViewportChange = () => setStatusMenuState(null);

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, []);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [quotesRes, clientsRes, leadsRes, paramsRes, catalogRes] = await Promise.all([
        supabase
          .from('quotes')
          .select(`
            *,
            client:clients(id, name, cuit, address, contact_name, contact_phone, contact_email),
            lead:leads(id, nombre, empresa, telefono, email),
            converted_wo:work_orders(id, order_number)
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('clients')
          .select('id, name, cuit, address, contact_name, contact_phone, contact_email')
          .neq('active', false)
          .order('name'),
        supabase
          .from('leads')
          .select('id, nombre, empresa, telefono, email, estado')
          .order('created_at', { ascending: false }),
        supabase
          .from('pricing_parameters')
          .select('parameters')
          .eq('id', 'default')
          .maybeSingle(),
        supabase
          .from('catalog_materials')
          .select('*')
          .order('name', { ascending: true }),
      ]);

      if (quotesRes.data) setQuotes(quotesRes.data);
      if (clientsRes.data) setClients(clientsRes.data);
      if (leadsRes.data) setLeads(leadsRes.data);
      if (paramsRes.data?.parameters) setPricingParams(paramsRes.data.parameters);
      if (catalogRes && !catalogRes.error && catalogRes.data) setCatalogOverrides(catalogRes.data);
    } catch (err) {
      console.error('Error al cargar datos de cotizaciones:', err);
      Swal.fire('Error', 'No se pudieron cargar los presupuestos.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Catálogo Extras vivo desde parámetros + materiales especiales de Supabase
  const catalogItems = useMemo(() => {
    return buildMaterialsCatalog(pricingParams, catalogOverrides);
  }, [pricingParams, catalogOverrides]);

  // Pre-cargar materiales relevados cuando se ingresa desde una OT (?fromOrder=<id>)
  useEffect(() => {
    const fromOrderId = searchParams.get('fromOrder');
    if (!fromOrderId || isLoading || prefilledOrderRef.current === fromOrderId) return;
    prefilledOrderRef.current = fromOrderId;

    let isCancelled = false;
    (async () => {
      try {
        const { data: srcOrder, error: srcErr } = await supabase
          .from('work_orders')
          .select(`
            id, order_number, type, client_id, observations, indoor_work_notes,
            client:clients(id, name, cuit, address, contact_phone, contact_email),
            plant:plants(name, address),
            extras(id, description, quantity, unit, cost_price, unit_price)
          `)
          .eq('id', fromOrderId)
          .maybeSingle();

        if (isCancelled || srcErr || !srcOrder) return;

        setEditingQuoteId(null);
        setSourceType(srcOrder.client_id ? 'client' : 'manual');
        setSelectedClientId(srcOrder.client_id || '');
        setSelectedLeadId('');
        setClientName(srcOrder.client?.name || '');
        setClientEmail(srcOrder.client?.contact_email || '');
        setClientPhone(srcOrder.client?.contact_phone || '');
        setClientCuit(srcOrder.client?.cuit || '');
        setClientAddress(srcOrder.plant?.address || srcOrder.client?.address || '');
        setClientIvaCondition('Responsable Inscripto');
        setTemplateType('standard');
        setDollarReference('');
        setWorkOrderType(
          srcOrder.type === 'preventive' || srcOrder.type === 'installation' || srcOrder.type === 'corrective'
            ? srcOrder.type
            : 'obra'
        );
        setTitle(
          `Trabajos según relevamiento ${srcOrder.order_number || ''}${srcOrder.plant?.name ? ` · ${srcOrder.plant.name}` : ''}`.trim()
        );
        setValidUntil(addDaysArgentina(2));
        setNotes(srcOrder.indoor_work_notes || srcOrder.observations || '');
        setIvaRate(21);
        setCatalogQuery('');
        setIsCatalogDropdownOpen(false);
        setGlobalMarginPct('40');

        const mappedItems = (srcOrder.extras || []).map((ext, idx) => {
          const desc = (ext.description || '').trim();
          const suggested = findSuggestedPrice(desc, catalogItems);
          const match = catalogItems.find(
            (ci) => ci.name.toLowerCase() === desc.toLowerCase() || (suggested && ci.name === suggested.matched_name)
          );
          const qty = Number(ext.quantity) || 1;
          const costPrice = Number(ext.cost_price) > 0
            ? Number(ext.cost_price)
            : (match ? roundCurrency(Number(match.costPrice) || 0) : '');
          const unitPrice = Number(ext.unit_price) > 0
            ? Number(ext.unit_price)
            : match && Number(match.netPrice) > 0
            ? roundCurrency(Number(match.netPrice))
            : costPrice !== '' && Number(costPrice) > 0
            ? roundCurrency(Number(costPrice) * 1.4)
            : '';
          return {
            id: Date.now() + idx + Math.random(),
            description: desc,
            unit: ext.unit || match?.unit || 'unidad',
            quantity: qty,
            cost_price: costPrice,
            unit_price: unitPrice,
            discount_pct: 0,
            subtotal: unitPrice !== '' ? calcItemSubtotal(qty, unitPrice, 0) : 0,
          };
        });

        setItems(
          mappedItems.length > 0
            ? mappedItems
            : [{ id: 1, description: '', unit: 'unidad', quantity: 1, cost_price: '', unit_price: '', discount_pct: 0, subtotal: 0 }]
        );
        setIsModalOpen(true);
        setSearchParams({}, { replace: true });
      } catch (err) {
        console.warn('Error cargando materiales de la orden para presupuestar:', err);
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [searchParams, isLoading, catalogItems, setSearchParams]);

  const filteredCatalogOptions = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    if (!q) return catalogItems;
    return catalogItems.filter((item) => {
      const inName = item.name.toLowerCase().includes(q);
      const inCat = item.category.toLowerCase().includes(q);
      const inKw = Array.isArray(item.keywords) && item.keywords.some((k) => k.toLowerCase().includes(q));
      return inName || inCat || inKw;
    });
  }, [catalogItems, catalogQuery]);

  // KPIs
  const kpiStats = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const monthQuotes = quotes.filter((q) => {
      const d = new Date(q.created_at);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });

    const totalCotizadoMes = monthQuotes.reduce((acc, q) => acc + (Number(q.total) || 0), 0);
    const pendientes = quotes.filter((q) => q.status === 'draft' || q.status === 'sent').length;
    const aprobadosOConvertidos = quotes.filter((q) => q.status === 'approved' || q.status === 'converted').length;
    const totalQuotesCount = quotes.length;
    const tasaConversion = totalQuotesCount > 0 ? (aprobadosOConvertidos / totalQuotesCount) * 100 : 0;

    return {
      totalCotizadoMes,
      pendientes,
      aprobadosOConvertidos,
      tasaConversion: tasaConversion.toFixed(1),
    };
  }, [quotes]);

  // Filtro de lista
  const filteredQuotes = useMemo(() => {
    return quotes.filter((q) => {
      if (statusFilter !== 'all' && q.status !== statusFilter) return false;

      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase().trim();
      const num = String(q.quote_number || '').toLowerCase();
      const cli = String(q.client_name || '').toLowerCase();
      const tit = String(q.title || '').toLowerCase();
      const phone = String(q.client_phone || '').toLowerCase();
      const email = String(q.client_email || '').toLowerCase();

      return (
        num.includes(term) ||
        cli.includes(term) ||
        tit.includes(term) ||
        phone.includes(term) ||
        email.includes(term)
      );
    });
  }, [quotes, statusFilter, searchTerm]);

  // Selección de origen al crear
  const handleClientSelect = (clientId) => {
    setSelectedClientId(clientId);
    const c = clients.find((item) => item.id === clientId);
    if (c) {
      setClientName(c.name || '');
      setClientEmail(c.contact_email || '');
      setClientPhone(c.contact_phone || '');
      setClientCuit(c.cuit || '');
      setClientAddress(c.address || '');
    }
  };

  const handleLeadSelect = (leadId) => {
    setSelectedLeadId(leadId);
    const l = leads.find((item) => item.id === leadId);
    if (l) {
      setClientName(l.empresa || l.nombre || '');
      setClientEmail(l.email || '');
      setClientPhone(l.telefono || '');
      setClientCuit('');
      setClientAddress('');
    }
  };

  // Selector de Plantilla Oficial
  const handleSelectTemplate = (nextTemplate) => {
    const tpl = QUOTE_TEMPLATES[nextTemplate] || QUOTE_TEMPLATES.standard;
    setTemplateType(tpl.id);
    setValidUntil(addDaysArgentina(tpl.validityDays));
    setWorkOrderType(tpl.defaultWorkOrderType);

    if (tpl.id === 'obra') {
      setNotes(buildObraTemplateNotes(dollarReference));
    } else if (notes.includes('FORMA DE PAGO en certificaciones quincenales')) {
      setNotes('');
    }
  };

  const handleDollarReferenceChange = (val) => {
    setDollarReference(val);
    if (templateType === 'obra') {
      const formatted = formatDollarToken(val);
      setNotes((prev) => {
        if (!prev.trim()) return buildObraTemplateNotes(val);
        if (prev.includes('Referencia tipo vendedor Banco Nación a ')) {
          return prev.replace(
            /Referencia tipo vendedor Banco Nación a [^)]*\/USD\)/,
            `Referencia tipo vendedor Banco Nación a ${formatted}/USD)`
          );
        }
        return prev;
      });
    }
  };

  // Constructor de ítems dinámico
  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      { id: Date.now(), description: '', unit: 'unidad', quantity: 1, cost_price: '', unit_price: '', discount_pct: 0, subtotal: 0 },
    ]);
  };

  const handleAddFromCatalog = (catalogItem) => {
    const netP = roundCurrency(Number(catalogItem.netPrice) || 0);
    const newRow = {
      id: Date.now() + Math.random(),
      description: catalogItem.name,
      unit: catalogItem.unit || 'unidad',
      quantity: 1,
      cost_price: roundCurrency(Number(catalogItem.costPrice) || 0),
      unit_price: netP,
      discount_pct: 0,
      subtotal: netP,
    };

    setItems((prev) => {
      if (
        prev.length === 1 &&
        !prev[0].description.trim() &&
        !Number(prev[0].unit_price) &&
        !Number(prev[0].cost_price)
      ) {
        return [newRow];
      }
      return [...prev, newRow];
    });
    setCatalogQuery('');
    setIsCatalogDropdownOpen(false);
  };

  const handleApplyGlobalMargin = (pctInput) => {
    const pct = parseFloat(pctInput);
    if (Number.isNaN(pct) || pct < 0) return;
    setGlobalMarginPct(String(pct));

    setItems((prev) =>
      prev.map((it) => {
        const cost = parseFloat(it.cost_price) || 0;
        if (cost <= 0) return it;
        const nextUnitPrice = roundCurrency(cost * (1 + pct / 100));
        return {
          ...it,
          unit_price: nextUnitPrice,
          subtotal: calcItemSubtotal(it.quantity, nextUnitPrice, it.discount_pct),
        };
      })
    );
  };

  const handleRemoveItem = (idx) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateItem = (idx, field, val) => {
    setItems((prev) => {
      const next = [...prev];
      const current = { ...next[idx], [field]: val };
      current.subtotal = calcItemSubtotal(current.quantity, current.unit_price, current.discount_pct);
      next[idx] = current;
      return next;
    });
  };

  // Cálculos de totales y rentabilidad interna en vivo
  const subtotal = useMemo(() => {
    return roundCurrency(items.reduce((acc, it) => acc + (Number(it.subtotal) || 0), 0));
  }, [items]);

  const ivaAmount = useMemo(() => {
    if (ivaRate <= 0) return 0;
    return roundCurrency(subtotal * (ivaRate / 100));
  }, [subtotal, ivaRate]);

  const total = useMemo(() => {
    return roundCurrency(subtotal + ivaAmount);
  }, [subtotal, ivaAmount]);

  const costTotal = useMemo(() => {
    return roundCurrency(
      items.reduce((acc, it) => {
        const q = Math.max(0, parseFloat(it.quantity) || 0);
        const cp = Math.max(0, parseFloat(it.cost_price) || 0);
        return acc + q * cp;
      }, 0)
    );
  }, [items]);

  const estimatedProfit = useMemo(() => {
    return roundCurrency(subtotal - costTotal);
  }, [subtotal, costTotal]);

  const profitMarginPct = useMemo(() => {
    if (subtotal <= 0) return 0;
    return (estimatedProfit / subtotal) * 100;
  }, [estimatedProfit, subtotal]);

  const profitTrafficLight = useMemo(() => {
    if (profitMarginPct >= 25) {
      return {
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        textClass: 'text-emerald-600 dark:text-emerald-400',
        dotClass: 'bg-emerald-500',
        label: 'Saludable (≥ 25%)',
      };
    }
    if (profitMarginPct >= 10) {
      return {
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        textClass: 'text-amber-600 dark:text-amber-400',
        dotClass: 'bg-amber-500',
        label: 'Ajustado (10% - 24%)',
      };
    }
    return {
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      textClass: 'text-rose-600 dark:text-rose-400',
      dotClass: 'bg-rose-500',
      label: 'Margen Bajo (< 10%)',
    };
  }, [profitMarginPct]);

  // Abrir Modal de Creación
  const handleOpenCreate = () => {
    setEditingQuoteId(null);
    setSourceType('client');
    setSelectedClientId('');
    setSelectedLeadId('');
    setClientName('');
    setClientEmail('');
    setClientPhone('');
    setClientCuit('');
    setClientAddress('');
    setClientIvaCondition('Responsable Inscripto');
    setTemplateType('standard');
    setDollarReference('');
    setTitle('');
    setWorkOrderType('corrective');
    setValidUntil(addDaysArgentina(2));
    setNotes('');
    setIvaRate(21);
    setCatalogQuery('');
    setIsCatalogDropdownOpen(false);
    setGlobalMarginPct('40');
    setItems([{ id: 1, description: '', unit: 'unidad', quantity: 1, cost_price: '', unit_price: '', discount_pct: 0, subtotal: 0 }]);
    setIsModalOpen(true);
  };

  // Abrir Modal de Edición
  const handleOpenEdit = (quote) => {
    if (quote.status === 'converted') {
      return Swal.fire('No editable', 'Este presupuesto ya fue convertido en Orden de Trabajo y se encuentra cerrado.', 'info');
    }
    setEditingQuoteId(quote.id);
    setSelectedClientId(quote.client_id || '');
    setSelectedLeadId(quote.lead_id || '');
    setSourceType(quote.client_id ? 'client' : (quote.lead_id ? 'lead' : 'manual'));
    setClientName(quote.client_name || '');
    setClientEmail(quote.client_email || '');
    setClientPhone(quote.client_phone || '');
    setClientCuit(quote.client_cuit || quote.client?.cuit || '');
    setClientAddress(quote.client_address || quote.client?.address || '');
    setClientIvaCondition(quote.client_iva_condition || 'Responsable Inscripto');
    setTemplateType(quote.template_type || 'standard');
    setDollarReference(
      quote.dollar_reference !== null && quote.dollar_reference !== undefined
        ? String(quote.dollar_reference)
        : ''
    );
    setTitle(quote.title || '');
    setWorkOrderType(quote.work_order_type || 'corrective');
    setValidUntil(quote.valid_until || '');
    setNotes(quote.notes || '');
    setIvaRate(quote.iva_rate !== undefined && quote.iva_rate !== null ? Number(quote.iva_rate) : 21);
    setCatalogQuery('');
    setIsCatalogDropdownOpen(false);
    setGlobalMarginPct('40');

    const loadedItems = Array.isArray(quote.items) && quote.items.length > 0
      ? quote.items.map((it, idx) => {
          const d = Math.max(0, Math.min(100, Number(it.discount_pct) || 0));
          return {
            id: idx + 1,
            description: it.description || '',
            unit: it.unit || 'unidad',
            quantity: it.quantity || 1,
            cost_price: it.cost_price !== undefined && it.cost_price !== null ? it.cost_price : '',
            unit_price: it.unit_price || '',
            discount_pct: d,
            subtotal:
              it.subtotal !== undefined && it.subtotal !== null
                ? Number(it.subtotal)
                : calcItemSubtotal(it.quantity || 1, it.unit_price || 0, d),
          };
        })
      : [{ id: 1, description: '', unit: 'unidad', quantity: 1, cost_price: '', unit_price: '', discount_pct: 0, subtotal: 0 }];
    setItems(loadedItems);
    setIsModalOpen(true);
  };

  // Guardar Presupuesto (Crear / Actualizar)
  const handleSubmitQuote = async (e) => {
    e.preventDefault();
    if (!clientName.trim()) {
      return Swal.fire('Datos incompletos', 'Por favor ingresá el nombre o razón social del cliente.', 'warning');
    }
    if (!title.trim()) {
      return Swal.fire('Datos incompletos', 'Por favor ingresá un título o asunto del presupuesto.', 'warning');
    }
    if (items.some((it) => !it.description.trim() || Number(it.quantity) <= 0)) {
      return Swal.fire('Ítems incompletos', 'Cada ítem debe contar con una descripción y cantidad válida.', 'warning');
    }

    setIsSubmitting(true);
    try {
      const formattedItems = items.map((it) => {
        const discountPct = Math.max(0, Math.min(100, Number(it.discount_pct) || 0));
        return {
          description: it.description.trim(),
          unit: (it.unit || 'unidad').trim(),
          quantity: Number(it.quantity) || 1,
          cost_price: roundCurrency(Number(it.cost_price) || 0),
          unit_price: roundCurrency(Number(it.unit_price) || 0),
          discount_pct: discountPct,
          subtotal: roundCurrency(Number(it.subtotal) || 0),
        };
      });

      const parsedDollar = dollarReference !== '' && !Number.isNaN(Number(dollarReference))
        ? Number(dollarReference)
        : null;

      const payload = {
        client_id: sourceType === 'client' && selectedClientId ? selectedClientId : null,
        lead_id: sourceType === 'lead' && selectedLeadId ? selectedLeadId : null,
        client_name: clientName.trim(),
        client_email: clientEmail.trim() || null,
        client_phone: clientPhone.trim() || null,
        client_cuit: clientCuit.trim() || null,
        client_address: clientAddress.trim() || null,
        client_iva_condition: clientIvaCondition || 'Responsable Inscripto',
        template_type: templateType || 'standard',
        dollar_reference: parsedDollar,
        title: title.trim(),
        work_order_type: workOrderType,
        items: formattedItems,
        subtotal,
        iva_rate: ivaRate,
        iva_amount: ivaAmount,
        total,
        cost_total: costTotal,
        estimated_profit: estimatedProfit,
        valid_until: validUntil || null,
        notes: notes.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const saveQuote = async (quotePayload) => {
        if (!editingQuoteId) {
          return supabase.from('quotes').insert({
            ...quotePayload,
            created_by: profile?.id || null,
            status: 'draft',
          });
        }
        return supabase.from('quotes').update(quotePayload).eq('id', editingQuoteId);
      };

      let activePayload = { ...payload };
      let { error } = await saveQuote(activePayload);

      // Fallback defensivo si la migración 042 aún no fue ejecutada en Supabase
      const errMsg042 = String(error?.message || '');
      if (
        error &&
        (errMsg042.includes('client_cuit') ||
          errMsg042.includes('client_address') ||
          errMsg042.includes('client_iva_condition') ||
          errMsg042.includes('template_type') ||
          errMsg042.includes('dollar_reference'))
      ) {
        const {
          client_cuit: _cc,
          client_address: _ca,
          client_iva_condition: _ci,
          template_type: _tt,
          dollar_reference: _dr,
          ...without042
        } = activePayload;
        activePayload = without042;
        ({ error } = await saveQuote(activePayload));
      }

      // Fallback defensivo si la migración 041 aún no fue ejecutada en Supabase
      const errMsg041 = String(error?.message || '');
      if (
        error &&
        (errMsg041.includes('cost_total') || errMsg041.includes('estimated_profit'))
      ) {
        const { cost_total: _ct, estimated_profit: _ep, ...legacyPayload } = activePayload;
        ({ error } = await saveQuote(legacyPayload));
      }

      if (error) throw error;

      Swal.fire(
        editingQuoteId ? 'Presupuesto Actualizado' : 'Presupuesto Creado',
        editingQuoteId
          ? 'Los cambios han sido guardados.'
          : 'El presupuesto comercial fue generado exitosamente.',
        'success'
      );

      setIsModalOpen(false);
      await loadData();
    } catch (err) {
      console.error('Error guardando presupuesto:', err);
      Swal.fire('Error', 'No se pudo guardar el presupuesto: ' + err.message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Descarga PDF
  const handleDownloadPDF = async (quote) => {
    try {
      const enrichedQuote = {
        ...quote,
        client_cuit: quote.client_cuit || quote.client?.cuit || null,
        client_address: quote.client_address || quote.client?.address || null,
        contact_name: quote.contact_name || quote.client?.contact_name || null,
      };

      let pdfOptions = {};
      if (enrichedQuote.template_type === 'maintenance_annual' && enrichedQuote.client_id) {
        const { data: plantsData } = await supabase
          .from('plants')
          .select('id, name, address, floor, active')
          .eq('client_id', enrichedQuote.client_id)
          .neq('active', false)
          .order('name');

        const plants = plantsData || [];
        let equipment = [];
        if (plants.length > 0) {
          const { data: eqData } = await supabase
            .from('equipment')
            .select('id, plant_id, type, brand, model, capacity_btu, capacity_tr_fg, active')
            .in('plant_id', plants.map((p) => p.id))
            .neq('active', false)
            .order('plant_id');
          equipment = eqData || [];
        }
        pdfOptions = { plants, equipment };
      }

      await openAndDownloadPDF(generateQuotePDF(enrichedQuote, pdfOptions));
    } catch (err) {
      console.error('Error generando PDF de presupuesto:', err);
      Swal.fire('Error', 'No se pudo generar el documento PDF.', 'error');
    }
  };

  // Enviar por WhatsApp
  const handleSendWhatsApp = async (quote) => {
    const cleanPhone = String(quote.client_phone || '').replace(/\D/g, '');
    const validUntilStr = quote.valid_until ? formatDate(quote.valid_until) : '15 días corridos';

    const msg =
      `Hola *${quote.client_name}*, les escribimos de *4S Clima* para acercarles el Presupuesto Oficial N° *${quote.quote_number}* por el servicio de *${quote.title}*.\n\n` +
      `• *Total Cotizado:* ${formatCurrency(quote.total)} (IVA ${quote.iva_rate}%)\n` +
      `• *Validez comercial:* hasta el ${validUntilStr}\n\n` +
      `Adjuntamos el detalle completo. Quedamos a su entera disposición para coordinar la ejecución del servicio.\n` +
      `Muchas gracias.\n` +
      `_4S Clima - Instalaciones y Mantenimiento Térmico Industrial_`;

    if (quote.status === 'draft') {
      await supabase
        .from('quotes')
        .update({ status: 'sent', updated_at: new Date().toISOString() })
        .eq('id', quote.id);
      setQuotes((prev) =>
        prev.map((q) => (q.id === quote.id ? { ...q, status: 'sent' } : q))
      );
    }

    if (cleanPhone) {
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    } else {
      navigator.clipboard.writeText(msg);
      Swal.fire({
        icon: 'info',
        title: 'Mensaje Copiado al Portapapeles',
        text: 'El cliente no tiene teléfono cargado. Copiamos el mensaje para que lo pegues en WhatsApp o Email.',
        confirmButtonText: 'Entendido',
      });
    }
  };

  // Cambiar Estado Rápido
  const handleToggleStatusMenu = (quote, e) => {
    e.stopPropagation();
    if (statusMenuState?.quote?.id === quote.id) {
      setStatusMenuState(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuW = 164;
    const estMenuH = 156;
    const openUp = window.innerHeight - rect.bottom < estMenuH && rect.top > estMenuH;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW));
    setStatusMenuState({
      quote,
      left,
      openUp,
      anchorTop: rect.top,
      anchorBottom: rect.bottom,
    });
  };

  const handleStatusChange = async (quoteId, nextStatus) => {
    setStatusMenuState(null);
    try {
      const { error } = await supabase
        .from('quotes')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', quoteId);

      if (error) throw error;
      setQuotes((prev) =>
        prev.map((q) => (q.id === quoteId ? { ...q, status: nextStatus } : q))
      );
    } catch (err) {
      console.error('Error actualizando estado:', err);
      Swal.fire('Error', 'No se pudo cambiar el estado: ' + err.message, 'error');
    }
  };

  // Convertir en Orden de Trabajo (1 clic)
  const handleConvertToWorkOrder = async (quote) => {
    if (quote.status === 'converted' && quote.converted_work_order_id) {
      navigate(`/ordenes/${quote.converted_work_order_id}`);
      return;
    }

    const result = await Swal.fire({
      title: '¿Convertir Presupuesto en Orden de Trabajo?',
      html: `
        <div class="text-left text-xs space-y-2">
          <p>Se ejecutará la conversión comercial directa de <strong>${quote.quote_number}</strong> (${formatCurrency(quote.total)}):</p>
          <ul class="list-disc pl-5 text-gray-600 dark:text-gray-300 space-y-1">
            <li>Se creará una nueva <strong>Orden de Trabajo Pendiente</strong> en el sistema.</li>
            <li>${!quote.client_id ? 'Se creará automáticamente el <strong>Cliente Oficial</strong> en base al contacto.' : 'Se vinculará al cliente actual.'}</li>
            <li>Los ítems presupuestados se migrarán automáticamente como <strong>Materiales/Extras</strong> de la orden.</li>
            <li>El presupuesto pasará a estado <strong>Convertido</strong>.</li>
          </ul>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, Convertir a OT',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2563eb',
    });

    if (!result.isConfirmed) return;

    Swal.fire({
      title: 'Creando Orden de Trabajo...',
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading(),
    });

    try {
      let targetClientId = quote.client_id;

      // 1. Si no tiene cliente oficial asociado, se da de alta automáticamente
      if (!targetClientId) {
        const { data: newClient, error: clientErr } = await supabase
          .from('clients')
          .insert({
            name: quote.client_name,
            cuit: quote.client_cuit || null,
            contact_name: quote.client_name,
            contact_phone: quote.client_phone || null,
            contact_email: quote.client_email || null,
            address: quote.client_address || 'A coordinar',
            active: true,
          })
          .select()
          .single();

        if (clientErr) throw new Error('Error al dar de alta el cliente: ' + clientErr.message);
        targetClientId = newClient.id;

        // Si venía de un lead, actualizar estado de lead
        if (quote.lead_id) {
          await supabase
            .from('leads')
            .update({
              estado: 'convertido',
              converted_client_id: targetClientId,
              updated_at: new Date().toISOString(),
            })
            .eq('id', quote.lead_id);
        }
      }

      // 2. Generar número de OT
      const randomHex = Math.random().toString(16).slice(2, 6).toUpperCase();
      const orderNumber = `OT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomHex}`;

      // 3. Crear Orden de Trabajo en public.work_orders
      const { data: newWo, error: woErr } = await supabase
        .from('work_orders')
        .insert({
          order_number: orderNumber,
          client_id: targetClientId,
          type: quote.work_order_type || 'corrective',
          scheduled_date: getArgentinaDate(),
          status: 'pending',
          checklist_status: 'draft',
          total_amount: quote.total,
          observations: `[Generada desde Presupuesto Oficial ${quote.quote_number}]\nProyecto: ${quote.title}${quote.notes ? `\nCondiciones: ${quote.notes}` : ''}`,
          is_custom_location: false,
        })
        .select()
        .single();

      if (woErr) throw new Error('Error al generar la orden de trabajo: ' + woErr.message);

      // 4. Copiar ítems presupuestados como extras en public.extras (conservando cost_price para Job Costing)
      const itemsList = Array.isArray(quote.items) ? quote.items : [];
      if (itemsList.length > 0) {
        const extrasPayload = itemsList.map((it) => {
          const discountPct = Math.max(0, Math.min(100, Number(it.discount_pct) || 0));
          const effectiveUnitPrice = roundCurrency((Number(it.unit_price) || 0) * (1 - discountPct / 100));
          return {
            work_order_id: newWo.id,
            description: it.description,
            quantity: Number(it.quantity) || 1,
            unit_price: effectiveUnitPrice,
            cost_price: roundCurrency(Number(it.cost_price) || 0),
            billed: false,
            unit: it.unit || 'unidad',
          };
        });
        await supabase.from('extras').insert(extrasPayload);
      }

      // 5. Marcar presupuesto como convertido
      await supabase
        .from('quotes')
        .update({
          status: 'converted',
          client_id: targetClientId,
          converted_work_order_id: newWo.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', quote.id);

      await loadData();

      Swal.fire({
        icon: 'success',
        title: '¡Orden de Trabajo Creada!',
        html: `Se generó la orden <strong>${orderNumber}</strong> vinculada al presupuesto <strong>${quote.quote_number}</strong>.`,
        showCancelButton: true,
        confirmButtonText: 'Ir al Detalle de la Orden',
        cancelButtonText: 'Permanecer en Presupuestos',
        confirmButtonColor: '#16a34a',
      }).then((res) => {
        if (res.isConfirmed) {
          navigate(`/ordenes/${newWo.id}`);
        }
      });
    } catch (err) {
      console.error('Error al convertir presupuesto:', err);
      Swal.fire('Error', err.message || 'No se pudo convertir el presupuesto.', 'error');
    }
  };

  // Eliminar Presupuesto
  const handleDeleteQuote = async (quote) => {
    if (quote.status === 'converted') {
      return Swal.fire('No permitido', 'No se puede eliminar un presupuesto ya convertido en orden de trabajo.', 'warning');
    }

    const res = await Swal.fire({
      title: '¿Eliminar presupuesto?',
      text: `Se borrará el presupuesto ${quote.quote_number}. Esta acción no se puede deshacer.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
    });

    if (res.isConfirmed) {
      const { error } = await supabase.from('quotes').delete().eq('id', quote.id);
      if (!error) {
        setQuotes((prev) => prev.filter((q) => q.id !== quote.id));
        Swal.fire('Eliminado', 'El presupuesto fue dado de baja.', 'success');
      } else {
        Swal.fire('Error', 'No se pudo eliminar: ' + error.message, 'error');
      }
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2.5">
            <FileText className="text-brand-500" size={26} />
            Presupuestos y Cotizaciones
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Gestión comercial de cotizaciones formales, exportación de PDF y conversión a órdenes de trabajo
          </p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="btn-primary flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus size={18} />
          Nuevo Presupuesto
        </button>
      </div>

      {/* Tarjetas Superiores de KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-5 border-l-4 border-l-brand-500 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Total Cotizado (Mes)
            </p>
            <h3 className="text-2xl font-extrabold text-gray-900 dark:text-white mt-1">
              {formatCurrency(kpiStats.totalCotizadoMes)}
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">Emisiones del mes en curso</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
            <DollarSign size={22} />
          </div>
        </div>

        <div className="card p-5 border-l-4 border-l-blue-500 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Pendientes
            </p>
            <h3 className="text-2xl font-extrabold text-blue-600 dark:text-blue-400 mt-1">
              {kpiStats.pendientes}
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">En borrador o enviados</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Clock size={22} />
          </div>
        </div>

        <div className="card p-5 border-l-4 border-l-emerald-500 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Aprobados / OTs
            </p>
            <h3 className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
              {kpiStats.aprobadosOConvertidos}
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">Aprobados o convertidos</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 size={22} />
          </div>
        </div>

        <div className="card p-5 border-l-4 border-l-purple-500 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Tasa de Conversión
            </p>
            <h3 className="text-2xl font-extrabold text-purple-600 dark:text-purple-400 mt-1">
              {kpiStats.tasaConversion}%
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">Efectividad comercial global</p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <TrendingUp size={22} />
          </div>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="card p-4 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-80">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por N°, cliente, obra..."
            className="input pl-10 text-xs w-full"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1 shrink-0">
            <Filter size={14} /> Estado:
          </span>
          {[
            { id: 'all', label: 'Todos' },
            { id: 'draft', label: 'Borrador' },
            { id: 'sent', label: 'Enviados' },
            { id: 'approved', label: 'Aprobados' },
            { id: 'converted', label: 'Convertidos a OT' },
            { id: 'rejected', label: 'Rechazados' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                statusFilter === tab.id
                  ? 'bg-brand-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lista / Tabla de Presupuestos */}
      <div className="card overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-8 h-8 border-3 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-gray-400">Cargando presupuestos comerciales...</p>
          </div>
        ) : filteredQuotes.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileText size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
            <h3 className="text-sm font-bold text-gray-700 dark:text-gray-300">
              No se encontraron presupuestos
            </h3>
            <p className="text-xs text-gray-400 max-w-sm mx-auto">
              {searchTerm || statusFilter !== 'all'
                ? 'Probá ajustando los términos de búsqueda o filtros de estado.'
                : 'Creá tu primer presupuesto comercial formal haciendo clic en "Nuevo Presupuesto".'}
            </p>
          </div>
        ) : (
          <div className="table-container border-0">
            <table>
              <thead>
                <tr>
                  <th>Presupuesto</th>
                  <th>Cliente / Contacto</th>
                  <th>Tipo / Título</th>
                  <th>Total Cotizado</th>
                  <th>Validez</th>
                  <th>Estado</th>
                  <th className="text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.map((q) => {
                  const sc = QUOTE_STATUS_COLORS[q.status] || QUOTE_STATUS_COLORS.draft;
                  const isExpired =
                    q.valid_until &&
                    new Date(q.valid_until) < new Date() &&
                    q.status !== 'approved' &&
                    q.status !== 'converted';

                  return (
                    <tr key={q.id}>
                      {/* Presupuesto */}
                      <td>
                        <span className="font-mono font-bold text-gray-900 dark:text-white text-xs block">
                          {q.quote_number}
                        </span>
                        <span className="text-[11px] text-gray-400 block mt-0.5">
                          {formatDate(q.created_at)}
                        </span>
                      </td>

                      {/* Cliente */}
                      <td>
                        <span className="font-bold text-gray-900 dark:text-white text-xs block">
                          {q.client_name}
                        </span>
                        {(q.client_phone || q.client_email) && (
                          <span className="text-[11px] text-gray-500 dark:text-gray-400 block mt-0.5">
                            {[q.client_phone, q.client_email].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>

                      {/* Obra / Tipo */}
                      <td>
                        <span className="font-semibold text-gray-900 dark:text-white text-xs block truncate max-w-[220px]" title={q.title}>
                          {q.title}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400 block mt-0.5">
                          {WORK_ORDER_TYPE_LABELS[q.work_order_type] || q.work_order_type}
                          {q.template_type && QUOTE_TEMPLATES[q.template_type] ? ` · ${QUOTE_TEMPLATES[q.template_type].shortLabel}` : ''}
                        </span>
                      </td>

                      {/* Total */}
                      <td>
                        <span className="font-mono font-extrabold text-gray-900 dark:text-white text-sm block">
                          {formatCurrency(q.total)}
                        </span>
                        <span className="text-[10px] text-gray-400 block mt-0.5">
                          {Number(q.iva_rate) > 0 ? `Incluye IVA (${q.iva_rate}%)` : 'Sin IVA discriminado'}
                        </span>
                        {Number(q.cost_total) > 0 && Number(q.subtotal) > 0 && (() => {
                          const estProfit = Number(q.estimated_profit ?? (Number(q.subtotal) - Number(q.cost_total)));
                          const pct = (estProfit / Number(q.subtotal)) * 100;
                          const colorCls = pct >= 25
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : pct >= 10
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400';
                          return (
                            <span className={`text-[10px] font-mono font-bold block mt-0.5 ${colorCls}`}>
                              Ganancia: {formatCurrency(estProfit)} ({pct.toFixed(1)}%)
                            </span>
                          );
                        })()}
                      </td>

                      {/* Validez */}
                      <td>
                        <span
                          className={`text-xs font-medium block ${
                            isExpired ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {q.valid_until ? formatDate(q.valid_until) : '15 días'}
                        </span>
                        {isExpired && (
                          <span className="text-[10px] text-rose-500 block">Vencido</span>
                        )}
                      </td>

                      {/* Estado con selector */}
                      <td>
                        <div className="flex items-center gap-1.5">
                          <span className={`badge border ${sc.bg} flex items-center gap-1.5`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
                            {QUOTE_STATUS_LABELS[q.status] || q.status}
                          </span>
                        </div>
                      </td>

                      {/* Acciones */}
                      <td>
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Descargar PDF */}
                          <button
                            onClick={() => handleDownloadPDF(q)}
                            className="p-1.5 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                            title="Descargar Presupuesto en PDF Membretado"
                          >
                            <Download size={16} />
                          </button>

                          {/* Enviar WhatsApp */}
                          <button
                            onClick={() => handleSendWhatsApp(q)}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                            title="Enviar resumen comercial por WhatsApp"
                          >
                            <MessageCircle size={16} />
                          </button>

                          {/* Convertir en OT o Ver OT */}
                          {q.status === 'converted' ? (
                            <button
                              onClick={() => q.converted_work_order_id && navigate(`/ordenes/${q.converted_work_order_id}`)}
                              className="px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-purple-100 transition-colors"
                              title="Ver Orden de Trabajo vinculada"
                            >
                              <span>Ver OT</span>
                              <ArrowRight size={13} />
                            </button>
                          ) : (
                            <button
                              onClick={() => handleConvertToWorkOrder(q)}
                              className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors shadow-xs"
                              title="Convertir este presupuesto en una Orden de Trabajo oficial"
                            >
                              <span>Convertir OT</span>
                              <ArrowRight size={13} />
                            </button>
                          )}

                          {/* Menú de cambio de estado rápido (clic para abrir sin recortes de tabla) */}
                          {q.status !== 'converted' && (
                            <button
                              type="button"
                              data-status-menu-trigger
                              onClick={(e) => handleToggleStatusMenu(q, e)}
                              className={`p-1.5 rounded-lg transition-colors ${
                                statusMenuState?.quote?.id === q.id
                                  ? 'bg-gray-200 dark:bg-slate-700 text-gray-800 dark:text-white'
                                  : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-slate-800'
                              }`}
                              title="Cambiar estado comercial"
                              aria-expanded={statusMenuState?.quote?.id === q.id}
                            >
                              <ChevronDown size={14} />
                            </button>
                          )}

                          {/* Editar */}
                          {q.status !== 'converted' && (
                            <button
                              onClick={() => handleOpenEdit(q)}
                              className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                              title="Editar Presupuesto"
                            >
                              <Edit3 size={15} />
                            </button>
                          )}

                          {/* Eliminar */}
                          {q.status !== 'converted' && (
                            <button
                              onClick={() => handleDeleteQuote(q)}
                              className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                              title="Eliminar Presupuesto"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Popover flotante de Estado (fuera del overflow de la tabla) */}
      {statusMenuState && (
        <div
          ref={statusMenuRef}
          style={{
            position: 'fixed',
            left: `${statusMenuState.left}px`,
            ...(statusMenuState.openUp
              ? { bottom: `${window.innerHeight - statusMenuState.anchorTop + 6}px` }
              : { top: `${statusMenuState.anchorBottom + 6}px` }),
          }}
          className="w-40 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl shadow-2xl p-1.5 z-50 text-xs space-y-0.5"
        >
          {statusMenuState.quote.status !== 'draft' && (
            <button
              type="button"
              onClick={() => handleStatusChange(statusMenuState.quote.id, 'draft')}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium"
            >
              Volver a Borrador
            </button>
          )}
          {statusMenuState.quote.status !== 'sent' && (
            <button
              type="button"
              onClick={() => handleStatusChange(statusMenuState.quote.id, 'sent')}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400 font-medium"
            >
              Marcar Enviado
            </button>
          )}
          {statusMenuState.quote.status !== 'approved' && (
            <button
              type="button"
              onClick={() => handleStatusChange(statusMenuState.quote.id, 'approved')}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 text-emerald-600 dark:text-emerald-400 font-medium"
            >
              Marcar Aprobado
            </button>
          )}
          {statusMenuState.quote.status !== 'rejected' && (
            <button
              type="button"
              onClick={() => handleStatusChange(statusMenuState.quote.id, 'rejected')}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800 text-rose-600 dark:text-rose-400 font-medium"
            >
              Marcar Rechazado
            </button>
          )}
        </div>
      )}

      {/* MODAL: Crear / Editar Presupuesto */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-5xl bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-slate-800 space-y-5 max-h-[92vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-brand-50 dark:bg-brand-950/50 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold">
                  <FileText size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    {editingQuoteId ? 'Editar Presupuesto' : 'Nuevo Presupuesto Comercial'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Completá los datos del cliente, ítems y validez del presupuesto
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSubmitQuote} className="space-y-4">
              {/* Origen del Cliente */}
              {!editingQuoteId && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Origen del Destinatario
                  </label>
                  <div className="flex gap-2">
                    {[
                      { id: 'client', label: 'Cliente Registrado' },
                      { id: 'lead', label: 'Consulta Web / Lead' },
                      { id: 'manual', label: 'Datos Manuales' },
                    ].map((tab) => (
                      <button
                        type="button"
                        key={tab.id}
                        onClick={() => {
                          setSourceType(tab.id);
                          if (tab.id === 'manual') {
                            setSelectedClientId('');
                            setSelectedLeadId('');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                          sourceType === tab.id
                            ? 'bg-brand-600 text-white shadow-xs'
                            : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Selector si es Cliente o Lead */}
              {!editingQuoteId && sourceType === 'client' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Seleccionar Cliente
                  </label>
                  <select
                    className="select text-xs w-full"
                    value={selectedClientId}
                    onChange={(e) => handleClientSelect(e.target.value)}
                  >
                    <option value="">Seleccionar cliente de la lista...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.contact_phone ? `(${c.contact_phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!editingQuoteId && sourceType === 'lead' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Seleccionar Consulta Web / Lead
                  </label>
                  <select
                    className="select text-xs w-full"
                    value={selectedLeadId}
                    onChange={(e) => handleLeadSelect(e.target.value)}
                  >
                    <option value="">Seleccionar lead de la lista...</option>
                    {leads.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.empresa || l.nombre} - {l.servicio || 'Consulta'} ({l.telefono || l.email || 'S/D'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Ficha de Contacto */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Cliente / Razón Social <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Ej. Distribuidora Sur S.A."
                    className="input text-xs w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Teléfono de Contacto
                  </label>
                  <input
                    type="text"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    placeholder="Ej. 11 2345-6789"
                    className="input text-xs w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Email de Contacto
                  </label>
                  <input
                    type="email"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    placeholder="contacto@empresa.com"
                    className="input text-xs w-full"
                  />
                </div>
              </div>

              {/* Datos Fiscales del Cliente */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    CUIT del Cliente
                  </label>
                  <input
                    type="text"
                    value={clientCuit}
                    onChange={(e) => setClientCuit(e.target.value)}
                    placeholder="Ej. 30-71833250-4"
                    className="input text-xs w-full font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Condición frente al IVA
                  </label>
                  <select
                    className="select text-xs w-full"
                    value={clientIvaCondition}
                    onChange={(e) => setClientIvaCondition(e.target.value)}
                  >
                    {IVA_CONDITIONS.map((cond) => (
                      <option key={cond} value={cond}>
                        {cond}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Domicilio Fiscal / Legal
                  </label>
                  <input
                    type="text"
                    value={clientAddress}
                    onChange={(e) => setClientAddress(e.target.value)}
                    placeholder="Ej. Av. Centenario 77, San Isidro"
                    className="input text-xs w-full"
                  />
                </div>
              </div>

              {/* Plantilla Oficial de Presupuesto y Dólar Referencia BNA */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Tipo / Plantilla de Presupuesto Oficial
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-400 whitespace-nowrap">
                      Dólar BNA Vendedor $
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={dollarReference}
                      onChange={(e) => handleDollarReferenceChange(e.target.value)}
                      placeholder="Ej. 1645"
                      className="input py-1 px-2 text-xs font-mono w-28 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {Object.values(QUOTE_TEMPLATES).map((tpl) => {
                    const isSelected = templateType === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(tpl.id)}
                        className={`text-left px-3 py-2 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-brand-400'
                        }`}
                      >
                        <span className="text-xs font-bold block">{tpl.label}</span>
                        <span className={`text-[10px] block mt-0.5 ${isSelected ? 'text-brand-100' : 'text-gray-400'}`}>
                          {tpl.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Obra, Tipo y Validez */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Título / Obra / Proyecto <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ej. Instalación VRF Piso 2"
                    className="input text-xs w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                    Tipo de Trabajo
                  </label>
                  <select
                    className="select text-xs w-full"
                    value={workOrderType}
                    onChange={(e) => setWorkOrderType(e.target.value)}
                  >
                    <option value="corrective">Correctivo / Reparación</option>
                    <option value="preventive">Mantenimiento Preventivo</option>
                    <option value="installation">Instalación Termomecánica</option>
                    <option value="obra">Obra Integral / Montaje</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400">
                      Válido Hasta (Fecha Vto.)
                    </label>
                    <div className="flex items-center gap-1">
                      {[2, 10, 15].map((days) => {
                        const targetDate = addDaysArgentina(days);
                        const isActive = validUntil === targetDate;
                        return (
                          <button
                            key={days}
                            type="button"
                            onClick={() => setValidUntil(targetDate)}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                              isActive
                                ? 'bg-brand-600 text-white border-brand-600'
                                : 'bg-white dark:bg-slate-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-brand-400'
                            }`}
                            title={`Fijar vencimiento en ${days} días (hora Argentina)`}
                          >
                            {days} días
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <input
                    type="date"
                    required
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="input text-xs w-full"
                  />
                </div>
              </div>

              {/* Constructor Dinámico de Ítems */}
              <div className="space-y-3 pt-2 border-t border-gray-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
                    Ítems y Materiales del Presupuesto
                  </label>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
                  >
                    <Plus size={14} /> Agregar Ítem Manual
                  </button>
                </div>

                {/* Barra rápida: Buscador de Catálogo Extras + Control de Margen Global */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70">
                  {/* Buscador / Selector desde Catálogo Extras */}
                  <div className="lg:col-span-7 relative" ref={catalogDropdownRef}>
                    <label className="block text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                      Agregar desde Catálogo Extras ({catalogItems.length} ítems)
                    </label>
                    <div className="relative">
                      <Package size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-500 pointer-events-none" />
                      <input
                        type="text"
                        value={catalogQuery}
                        onFocus={() => setIsCatalogDropdownOpen(true)}
                        onChange={(e) => {
                          setCatalogQuery(e.target.value);
                          setIsCatalogDropdownOpen(true);
                        }}
                        placeholder="Buscar material, combo o mano de obra (ej. caño 1/4, ménsula, 3000)..."
                        className="input pl-9 pr-8 py-2 text-xs w-full bg-white dark:bg-slate-900"
                      />
                      {(catalogQuery || isCatalogDropdownOpen) && (
                        <button
                          type="button"
                          onClick={() => {
                            setCatalogQuery('');
                            setIsCatalogDropdownOpen(false);
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                          title="Cerrar buscador"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {isCatalogDropdownOpen && (
                      <div className="absolute left-0 right-0 mt-1.5 max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 shadow-xl z-30 divide-y divide-gray-100 dark:divide-slate-800">
                        {filteredCatalogOptions.length === 0 ? (
                          <div className="p-3 text-xs text-gray-400 text-center">
                            No hay coincidencias en el Catálogo Extras para "{catalogQuery}".
                          </div>
                        ) : (
                          filteredCatalogOptions.map((catItem) => (
                            <button
                              key={catItem.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleAddFromCatalog(catItem);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-brand-50/70 dark:hover:bg-slate-800 transition-colors flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                                  {catItem.name}
                                </p>
                                <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                                  {catItem.category} · Unidad: {catItem.unit}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="text-[11px] font-mono font-bold text-gray-900 dark:text-white block">
                                  Venta: {formatCurrency(catItem.netPrice)}
                                </span>
                                <span className="text-[10px] font-mono text-gray-400 block">
                                  Costo: {formatCurrency(catItem.costPrice)}
                                </span>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* Control opcional: Aplicar margen general (%) */}
                  <div className="lg:col-span-5">
                    <label className="block text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                      Aplicar Margen General (%) sobre Costo
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[30, 40, 50].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleApplyGlobalMargin(preset)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                            Number(globalMarginPct) === preset
                              ? 'bg-brand-600 text-white border-brand-600'
                              : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-brand-400'
                          }`}
                          title={`Recalcular precio de venta con +${preset}% sobre costo interno`}
                        >
                          +{preset}%
                        </button>
                      ))}
                      <div className="flex items-center gap-1 flex-1 min-w-[110px]">
                        <div className="relative flex-1">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={globalMarginPct}
                            onChange={(e) => setGlobalMarginPct(e.target.value)}
                            className="input py-1.5 pl-2.5 pr-6 text-xs font-mono w-full bg-white dark:bg-slate-900"
                            title="Porcentaje de margen sobre costo interno"
                          />
                          <Percent size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyGlobalMargin(globalMarginPct)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-brand-600 dark:hover:bg-brand-700 text-white text-[11px] font-bold transition-colors shrink-0"
                        >
                          Aplicar
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Encabezado de Columnas de Ítems (Desktop) */}
                <div className="hidden md:grid md:grid-cols-[minmax(0,3.2fr)_1.1fr_0.8fr_1.3fr_1.3fr_0.9fr_1.4fr] gap-2 px-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                  <div className="pl-6">Descripción</div>
                  <div>Unidad</div>
                  <div className="text-center">Cant.</div>
                  <div>Costo Int. ($)</div>
                  <div>P. Unit. ($)</div>
                  <div className="text-center">% Dto.</div>
                  <div className="text-right pr-6">Subtotal</div>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {items.map((it, idx) => {
                    const baseUnits = ['unidad', 'metro', 'kg', 'litro', 'hora', 'u'];
                    const unitValue = it.unit || 'unidad';
                    const unitOptions = baseUnits.includes(unitValue)
                      ? baseUnits
                      : [unitValue, ...baseUnits];

                    return (
                      <div
                        key={it.id || idx}
                        className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-[minmax(0,3.2fr)_1.1fr_0.8fr_1.3fr_1.3fr_0.9fr_1.4fr] items-center gap-2 p-2 bg-gray-50 dark:bg-slate-800/50 rounded-xl border border-gray-200 dark:border-slate-700"
                      >
                        <div className="col-span-2 sm:col-span-3 md:col-span-1 flex items-center gap-1.5">
                          <span className="text-xs font-bold text-gray-400 w-4 text-center shrink-0">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            required
                            placeholder="Descripción del trabajo, material o equipo..."
                            value={it.description}
                            onChange={(e) => handleUpdateItem(idx, 'description', e.target.value)}
                            className="input py-2 px-2.5 text-xs w-full"
                          />
                        </div>

                        <div>
                          <select
                            value={unitValue}
                            onChange={(e) => handleUpdateItem(idx, 'unit', e.target.value)}
                            className="select py-2 px-2 text-xs w-full"
                            aria-label="Unidad"
                          >
                            {unitOptions.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            placeholder="Cant."
                            value={it.quantity}
                            onChange={(e) => handleUpdateItem(idx, 'quantity', e.target.value)}
                            className="input py-2 px-1.5 text-xs w-full text-center font-mono"
                            title="Cantidad"
                          />
                        </div>

                        <div className="relative">
                          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 pointer-events-none">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Costo"
                            value={it.cost_price}
                            onChange={(e) => handleUpdateItem(idx, 'cost_price', e.target.value)}
                            className="input py-2 pl-5 pr-1.5 text-xs w-full font-mono text-gray-600 dark:text-gray-300"
                            title="Costo interno unitario (no sale en el PDF)"
                          />
                        </div>

                        <div className="relative">
                          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 pointer-events-none">$</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="P. Venta"
                            value={it.unit_price}
                            onChange={(e) => handleUpdateItem(idx, 'unit_price', e.target.value)}
                            className="input py-2 pl-5 pr-1.5 text-xs w-full font-mono font-semibold"
                            title="Precio unitario de venta al cliente"
                          />
                        </div>

                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            placeholder="0"
                            value={it.discount_pct ?? 0}
                            onChange={(e) => handleUpdateItem(idx, 'discount_pct', e.target.value)}
                            className="input py-2 pl-1.5 pr-4 text-xs w-full text-right font-mono"
                            title="Porcentaje de descuento del ítem (% Dto.)"
                          />
                          <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400 pointer-events-none">%</span>
                        </div>

                        <div className="flex items-center justify-end gap-1">
                          <span className="text-xs font-mono font-bold text-gray-900 dark:text-white truncate" title={formatCurrency(it.subtotal)}>
                            {formatCurrency(it.subtotal)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            disabled={items.length <= 1}
                            className="p-1 text-gray-400 hover:text-red-500 disabled:opacity-30 shrink-0"
                            title="Quitar ítem"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Totales y Selector de IVA */}
              <div className="p-4 bg-gray-50 dark:bg-slate-800/70 rounded-2xl border border-gray-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-500 dark:text-gray-400">Subtotal Neto:</span>
                  <span className="font-mono font-bold text-gray-900 dark:text-white">
                    {formatCurrency(subtotal)}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-gray-500 dark:text-gray-400">Alícuota IVA:</span>
                    <select
                      value={ivaRate}
                      onChange={(e) => setIvaRate(Number(e.target.value))}
                      className="select text-xs py-0.5 px-2 font-semibold"
                    >
                      <option value="21">21% (General AFIP)</option>
                      <option value="0">0% (Sin IVA / Monotributo)</option>
                    </select>
                  </div>
                  <span className="font-mono font-semibold text-gray-700 dark:text-gray-300">
                    +{formatCurrency(ivaAmount)}
                  </span>
                </div>

                <div className="pt-2 border-t border-gray-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-sm font-extrabold text-gray-900 dark:text-white uppercase tracking-wider">
                    Total Presupuestado:
                  </span>
                  <span className="text-lg font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(total)}
                  </span>
                </div>
              </div>

              {/* Panel Interno de Rentabilidad (Solo visible en Admin, nunca en PDF) */}
              <div className="p-3.5 rounded-2xl bg-slate-100/80 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Lock size={12} className="text-slate-500" />
                    Análisis Interno de Rentabilidad (No visible en PDF)
                  </span>
                  <span className={`badge border text-[11px] ${profitTrafficLight.badgeClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${profitTrafficLight.dotClass}`} />
                    {profitTrafficLight.label}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="flex items-center justify-between text-xs bg-white/80 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-gray-500 dark:text-gray-400">
                      Costo Estimado Materiales/Insumos:
                    </span>
                    <span className="font-mono font-bold text-gray-900 dark:text-white">
                      {formatCurrency(costTotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-white/80 dark:bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-200/70 dark:border-slate-700/60">
                    <span className="text-gray-500 dark:text-gray-400">
                      Ganancia Neta Estimada (sin IVA):
                    </span>
                    <span className={`font-mono font-extrabold ${profitTrafficLight.textClass}`}>
                      {formatCurrency(estimatedProfit)} ({profitMarginPct.toFixed(1)}%)
                    </span>
                  </div>
                </div>

                {costTotal === 0 && subtotal > 0 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    Los ítems actuales tienen costo interno $0; ingresá el costo unitario o agregá desde el Catálogo para calcular el margen real.
                  </p>
                )}
              </div>

              {/* Notas y Condiciones */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400">
                    Condiciones Comerciales y Observaciones
                  </label>
                  {templateType === 'maintenance_annual' && (
                    <span className="text-[11px] text-brand-600 dark:text-brand-400 font-medium">
                      El PDF Anual incluirá portada, matriz de 20 tareas, ASHRAE, sucursales/equipos y cláusulas oficiales.
                    </span>
                  )}
                </div>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    templateType === 'maintenance_annual'
                      ? 'Observaciones particulares adicionales (opcional; se sumarán al contrato anual)...'
                      : 'Ej. Forma de pago 50% anticipo y 50% contra entrega. No incluye andamiaje para altura > 4m.'
                  }
                  rows={templateType === 'obra' ? 5 : 3}
                  className="input text-xs w-full resize-y"
                />
              </div>

              {/* Botones de acción del Modal */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                  className="btn-secondary text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn-primary text-xs"
                >
                  {isSubmitting ? 'Guardando...' : editingQuoteId ? 'Guardar Cambios' : 'Generar Presupuesto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
