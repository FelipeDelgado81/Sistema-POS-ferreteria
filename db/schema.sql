-- Sistema POS Ferreteria - schema inicial MVP

create extension if not exists pgcrypto;

create table if not exists categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists proveedores (
  id uuid primary key default gen_random_uuid(),
  rut text,
  razon_social text not null,
  contacto text,
  telefono text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists productos (
  id uuid primary key default gen_random_uuid(),
  codigo_barra text not null unique,
  nombre text not null,
  descripcion text,
  categoria_id uuid references categorias(id) on delete set null,
  proveedor_id uuid references proveedores(id) on delete set null,
  precio_compra numeric(12, 2) not null default 0 check (precio_compra >= 0),
  precio_venta_minorista numeric(12, 2) not null default 0 check (precio_venta_minorista >= 0),
  precio_venta_mayorista numeric(12, 2) not null default 0 check (precio_venta_mayorista >= 0),
  unidad text not null default 'unidad' check (unidad in ('unidad', 'metro', 'kilo', 'litro')),
  -- Negativo: se vendió algo que estaba en el estante pero no figuraba.
  stock numeric(12, 3) not null default 0,
  stock_minimo numeric(12, 3) not null default 0 check (stock_minimo >= 0),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists historial_precios_compra (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references productos(id) on delete cascade,
  proveedor_id uuid references proveedores(id) on delete set null,
  precio_compra numeric(12, 2) not null check (precio_compra >= 0),
  fecha timestamptz not null default now()
);

create table if not exists clientes (
  id uuid primary key default gen_random_uuid(),
  razon_social text not null,
  rut text unique,
  direccion text,
  email text,
  telefono text,
  tipo text not null default 'persona' check (tipo in ('persona', 'empresa')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists ventas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references clientes(id) on delete set null,
  fecha timestamptz not null default now(),
  subtotal numeric(12, 2) not null default 0 check (subtotal >= 0),
  descuento_tipo text not null default 'none' check (descuento_tipo in ('none', 'percent', 'fixed')),
  descuento_valor numeric(12, 2) not null default 0 check (descuento_valor >= 0),
  descuento_monto numeric(12, 2) not null default 0 check (descuento_monto >= 0),
  total numeric(12, 2) not null default 0 check (total >= 0),
  medio_pago text not null check (medio_pago in ('efectivo', 'tarjeta', 'transferencia', 'fiado', 'mixto')),
  estado text not null default 'completada' check (estado in ('completada', 'anulada')),
  monto_recibido numeric(12, 2),
  vuelto numeric(12, 2),
  tipo_documento text not null default 'comprobante_interno',
  numero_dte text,
  created_at timestamptz not null default now(),
  usuario_id uuid,
  usuario_nombre text,
  -- Parte con tarjeta de un pago mixto.
  monto_tarjeta numeric(12, 2) not null default 0 check (monto_tarjeta >= 0),
  -- Lo que se suma o resta al pagar en efectivo, porque no hay monedas de $1 ni $5.
  redondeo numeric(12, 2) not null default 0,
  -- Suma de lo devuelto, ya con el descuento que le toca. Lo vendido de verdad es total - devuelto.
  devuelto numeric(12, 2) not null default 0,
  pago_efectivo numeric(12, 2) generated always as (
    case medio_pago when 'efectivo' then total + redondeo when 'mixto' then total - monto_tarjeta + redondeo else 0 end
  ) stored,
  pago_tarjeta numeric(12, 2) generated always as (
    case medio_pago when 'tarjeta' then total when 'mixto' then monto_tarjeta else 0 end
  ) stored
);

create table if not exists detalle_ventas (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id) on delete cascade,
  producto_id uuid not null references productos(id),
  cantidad numeric(12, 3) not null check (cantidad > 0),
  precio_unitario numeric(12, 2) not null check (precio_unitario >= 0),
  precio_compra_unitario numeric(12, 2) not null default 0 check (precio_compra_unitario >= 0),
  total numeric(12, 2) not null check (total >= 0),
  cantidad_devuelta numeric(12, 3) not null default 0,
  total_devuelto numeric(12, 2) not null default 0,
  -- Parte de la cantidad que no figuraba en el stock al venderla.
  sin_stock numeric(12, 3) not null default 0,
  check (cantidad_devuelta between 0 and cantidad)
);

create table if not exists cotizaciones (
  id uuid primary key default gen_random_uuid(),
  numero integer generated always as identity unique,
  cliente_id uuid references clientes(id) on delete set null,
  fecha timestamptz not null default now(),
  -- Último día en que valen los precios.
  vence date not null,
  tipo_precio text not null check (tipo_precio in ('minorista', 'mayorista')),
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  descuento_tipo text not null default 'none' check (descuento_tipo in ('none', 'percent', 'fixed')),
  descuento_valor numeric(12, 2) not null default 0 check (descuento_valor >= 0),
  descuento_monto numeric(12, 2) not null default 0 check (descuento_monto >= 0),
  total numeric(12, 2) not null check (total >= 0),
  -- La venta en que terminó. Si esa venta se anula, la cotización se puede volver a usar.
  venta_id uuid references ventas(id) on delete set null,
  usuario_id uuid,
  usuario_nombre text
);

-- Guarda el nombre y la unidad: el papel que tiene el cliente no cambia aunque cambie el producto.
create table if not exists detalle_cotizaciones (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references cotizaciones(id) on delete cascade,
  orden integer not null,
  producto_id uuid references productos(id) on delete set null,
  nombre text not null,
  unidad text not null,
  cantidad numeric(12, 3) not null check (cantidad > 0),
  precio_unitario numeric(12, 2) not null check (precio_unitario > 0),
  total numeric(12, 2) not null check (total >= 0),
  unique (cotizacion_id, producto_id)
);

create table if not exists compras (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid references proveedores(id) on delete set null,
  fecha timestamptz not null default now(),
  numero_documento text,
  total numeric(12, 2) not null default 0 check (total >= 0),
  notas text,
  created_at timestamptz not null default now()
);

create table if not exists detalle_compras (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references compras(id) on delete cascade,
  producto_id uuid not null references productos(id),
  cantidad numeric(12, 3) not null check (cantidad > 0),
  costo_unitario numeric(12, 2) not null check (costo_unitario >= 0),
  total numeric(12, 2) not null check (total >= 0)
);

create table if not exists fiados (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid references ventas(id) on delete set null,
  cliente_id uuid not null references clientes(id) on delete cascade,
  saldo_pendiente numeric(12, 2) not null default 0 check (saldo_pendiente >= 0),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagado', 'anulado')),
  fecha timestamptz not null default now()
);

create table if not exists abonos_fiados (
  id uuid primary key default gen_random_uuid(),
  fiado_id uuid not null references fiados(id) on delete cascade,
  monto numeric(12, 2) not null check (monto > 0),
  fecha timestamptz not null default now(),
  notas text,
  medio_pago text not null default 'efectivo' check (medio_pago in ('efectivo', 'tarjeta', 'transferencia')),
  -- Un pago que cubre varias deudas deja un abono en cada una, todos con el mismo pago_id.
  pago_id uuid not null default gen_random_uuid(),
  -- Lo que bajó la deuda: en efectivo puede diferir del monto por el redondeo.
  monto_deuda numeric(12, 2) not null default 0,
  usuario text,
  -- Al corregir un abono, el nuevo conserva la fecha del pago. Esta es la de anotarlo.
  registrado_at timestamptz not null default now(),
  anulado_at timestamptz,
  anulado_por text,
  anulado_motivo text
);

create table if not exists caja_diaria (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique default (now() at time zone 'America/Santiago')::date,
  -- Más anchos que los montos que suman, para que el cierre siempre se pueda guardar.
  fondo_inicial numeric(18, 2) not null default 0 check (fondo_inicial >= 0),
  ventas_efectivo numeric(18, 2) not null default 0 check (ventas_efectivo >= 0),
  ventas_tarjeta numeric(18, 2) not null default 0,
  ventas_transferencia numeric(18, 2) not null default 0,
  ingresos numeric(18, 2) not null default 0 check (ingresos >= 0),
  retiros numeric(18, 2) not null default 0 check (retiros >= 0),
  efectivo_esperado numeric(18, 2) not null default 0,
  efectivo_fisico numeric(18, 2),
  diferencia numeric(18, 2),
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  abierta_por text,
  cerrada_por text
);

create table if not exists movimientos_caja (
  id uuid primary key default gen_random_uuid(),
  caja_id uuid not null references caja_diaria(id) on delete cascade,
  tipo text not null check (tipo in ('ingreso', 'retiro')),
  monto numeric(12, 2) not null check (monto > 0),
  descripcion text,
  usuario text,
  created_at timestamptz not null default now()
);

create table if not exists devoluciones (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id) on delete cascade,
  motivo text,
  fecha timestamptz not null default now(),
  usuario_id uuid,
  usuario_nombre text,
  -- Al devolver productos: monto = lo que se descuenta de la deuda + lo que vuelve por
  -- tarjeta o transferencia + el efectivo, antes de redondearlo. Al anular quedan en cero.
  monto numeric(12, 2) not null default 0,
  monto_efectivo numeric(12, 2) not null default 0,
  monto_otro numeric(12, 2) not null default 0,
  medio_otro text check (medio_otro in ('tarjeta', 'transferencia')),
  monto_deuda numeric(12, 2) not null default 0
);

create table if not exists detalle_devoluciones (
  id uuid primary key default gen_random_uuid(),
  devolucion_id uuid not null references devoluciones(id) on delete cascade,
  detalle_venta_id uuid not null references detalle_ventas(id) on delete cascade,
  cantidad numeric(12, 3) not null check (cantidad > 0),
  total numeric(12, 2) not null check (total >= 0)
);

create table if not exists ajustes_stock (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references productos(id) on delete cascade,
  stock_anterior numeric(12, 3) not null,
  stock_nuevo numeric(12, 3) not null check (stock_nuevo >= 0),
  motivo text not null,
  usuario_id uuid,
  usuario_nombre text,
  created_at timestamptz not null default now()
);

create table if not exists usuarios (
  id uuid primary key default gen_random_uuid(),
  usuario text not null unique check (usuario = lower(usuario) and usuario !~ '\s' and usuario <> ''),
  nombre text not null,
  rol text not null check (rol in ('admin', 'seller')),
  password_hash text not null,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Guarda la huella del token, no el token: leer la base no sirve para entrar.
create table if not exists sesiones (
  token_hash text primary key,
  usuario_id uuid not null references usuarios(id) on delete cascade,
  expira timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists boletas (
  id uuid primary key default gen_random_uuid(),
  -- Sin borrado en cascada: la boleta se guarda aunque se quiera borrar la venta.
  venta_id uuid not null references ventas(id),
  -- El número del SII. Se asigna al emitir y no se repite nunca.
  folio integer unique check (folio > 0),
  estado text not null default 'por_emitir' check (
    estado in ('por_emitir', 'pendiente', 'enviada', 'aceptada', 'rechazada', 'por_reemplazar', 'reemplazada')
  ),
  -- El archivo firmado, tal como se envía.
  xml text,
  track_id text,
  intentos integer not null default 0,
  proximo_intento timestamptz not null default now(),
  ultimo_error text,
  emitida timestamptz,
  enviada timestamptz,
  -- Cuánto de lo anulado o devuelto ya tiene su nota de crédito.
  nota_credito numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  check (estado = 'por_emitir' or (folio is not null and xml is not null and emitida is not null))
);

create table if not exists impresora (
  -- Una sola fila: hay una impresora por ferretería.
  id boolean primary key default true check (id),
  -- El nombre que tiene en Windows. Sin nombre está apagada.
  nombre text,
  -- Letras por línea: 48 en papel de 80 mm y 32 en el de 58 mm.
  ancho integer not null default 48 check (ancho in (32, 48)),
  al_vender boolean not null default true,
  cajon boolean not null default true,
  sin_tildes boolean not null default false,
  encabezado text not null default 'Ferretería ASR',
  pie text not null default 'Gracias por su compra'
);

create index if not exists idx_productos_categoria_id on productos(categoria_id);
create index if not exists idx_productos_proveedor_id on productos(proveedor_id);
create index if not exists idx_productos_codigo_barra on productos(codigo_barra);
create index if not exists idx_ventas_fecha on ventas(fecha);
create index if not exists idx_ventas_estado on ventas(estado);
create index if not exists idx_detalle_ventas_venta_id on detalle_ventas(venta_id);
create index if not exists idx_detalle_ventas_producto_id on detalle_ventas(producto_id);
create index if not exists idx_detalle_ventas_sin_stock on detalle_ventas(producto_id) where sin_stock > 0;
create index if not exists idx_cotizaciones_cliente_id on cotizaciones(cliente_id);
create index if not exists idx_cotizaciones_venta_id on cotizaciones(venta_id);
create index if not exists idx_detalle_cotizaciones_producto_id on detalle_cotizaciones(producto_id);
create index if not exists idx_compras_fecha on compras(fecha);
create index if not exists idx_compras_proveedor_id on compras(proveedor_id);
create index if not exists idx_detalle_compras_compra_id on detalle_compras(compra_id);
create index if not exists idx_detalle_compras_producto_id on detalle_compras(producto_id);
create index if not exists idx_fiados_cliente_id on fiados(cliente_id);
create index if not exists idx_fiados_venta_id on fiados(venta_id);
create index if not exists idx_abonos_fiados_fiado_id on abonos_fiados(fiado_id);
create index if not exists idx_abonos_fiados_pago_id on abonos_fiados(pago_id);
create index if not exists idx_devoluciones_venta_id on devoluciones(venta_id);
create index if not exists idx_detalle_devoluciones_devolucion_id on detalle_devoluciones(devolucion_id);
create index if not exists idx_historial_precios_compra_producto_id on historial_precios_compra(producto_id);
create index if not exists idx_historial_precios_compra_proveedor_id on historial_precios_compra(proveedor_id);
create index if not exists idx_ventas_cliente_id on ventas(cliente_id);
create index if not exists idx_caja_diaria_fecha on caja_diaria(fecha);
create index if not exists idx_movimientos_caja_caja_id on movimientos_caja(caja_id);
create index if not exists idx_ajustes_stock_producto_id on ajustes_stock(producto_id);
create index if not exists idx_sesiones_usuario_id on sesiones(usuario_id);

-- Productos vendidos sin stock que nadie ha contado desde entonces.
create or replace function productos_por_contar()
returns table (producto_id uuid, cantidad numeric, desde timestamptz) as $$
  select d.producto_id, sum(d.sin_stock) as cantidad, min(v.fecha) as desde
  from detalle_ventas d
  join ventas v on v.id = d.venta_id
  where d.sin_stock > 0
    and v.estado = 'completada'
    and d.cantidad_devuelta < d.cantidad
    and v.fecha > coalesce((select max(a.created_at) from ajustes_stock a where a.producto_id = d.producto_id), '-infinity')
  group by d.producto_id;
$$ language sql stable;

alter function productos_por_contar() set search_path = public;
revoke execute on function productos_por_contar() from public;

create index if not exists idx_boletas_por_atender on boletas(proximo_intento)
  where estado in ('por_emitir', 'pendiente', 'enviada');
-- Una sola boleta vigente por venta.
create unique index if not exists idx_boletas_venta_vigente on boletas(venta_id) where estado <> 'reemplazada';

alter table categorias enable row level security;
alter table proveedores enable row level security;
alter table productos enable row level security;
alter table historial_precios_compra enable row level security;
alter table clientes enable row level security;
alter table ventas enable row level security;
alter table detalle_ventas enable row level security;
alter table compras enable row level security;
alter table detalle_compras enable row level security;
alter table fiados enable row level security;
alter table abonos_fiados enable row level security;
alter table caja_diaria enable row level security;
alter table movimientos_caja enable row level security;
alter table devoluciones enable row level security;
alter table detalle_devoluciones enable row level security;
alter table ajustes_stock enable row level security;
alter table usuarios enable row level security;
alter table boletas enable row level security;
alter table impresora enable row level security;
alter table sesiones enable row level security;

create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

alter function set_updated_at() set search_path = public;

drop trigger if exists set_proveedores_updated_at on proveedores;
create trigger set_proveedores_updated_at
before update on proveedores
for each row execute function set_updated_at();

drop trigger if exists set_productos_updated_at on productos;
create trigger set_productos_updated_at
before update on productos
for each row execute function set_updated_at();

drop trigger if exists set_clientes_updated_at on clientes;
create trigger set_clientes_updated_at
before update on clientes
for each row execute function set_updated_at();

drop trigger if exists set_usuarios_updated_at on usuarios;
create trigger set_usuarios_updated_at
before update on usuarios
for each row execute function set_updated_at();

-- Regla chilena: de 1 a 5 pesos baja a la decena, de 6 a 9 sube.
create or replace function redondear_efectivo(p_monto numeric)
returns numeric as $$
  select ceil((p_monto - 5) / 10) * 10;
$$ language sql immutable;

alter function redondear_efectivo(numeric) set search_path = public;
revoke execute on function redondear_efectivo(numeric) from public;

create or replace function procesar_venta(
  p_items jsonb,
  p_medio_pago text,
  p_tipo_precio text default 'minorista',
  p_descuento_tipo text default 'none',
  p_descuento_valor numeric default 0,
  p_cliente_id uuid default null,
  p_monto_recibido numeric default null,
  p_total_esperado numeric default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null,
  p_monto_tarjeta numeric default null,
  p_cotizacion_id uuid default null
)
returns uuid as $$
declare
  v_item jsonb;
  v_producto productos%rowtype;
  v_venta_id uuid;
  v_cantidad numeric;
  v_precio_hoy numeric;
  v_precio_cotizado numeric;
  v_cotizada numeric;
  v_linea record;
  v_lineas jsonb := '[]';
  v_subtotal numeric := 0;
  -- La parte del subtotal que estaba en la cotización.
  v_subtotal_cotizado numeric := 0;
  v_base_descuento numeric;
  v_descuento_monto numeric := 0;
  v_total numeric := 0;
  v_en_efectivo numeric := 0;
  v_efectivo numeric := 0;
  v_vuelto numeric := null;
  v_cotizacion cotizaciones%rowtype;
  v_precios_de uuid := null;
  v_sin_stock numeric;
begin
  if jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no contiene productos';
  end if;

  if p_tipo_precio is null or p_tipo_precio not in ('minorista', 'mayorista') then
    raise exception 'Tipo de precio inválido';
  end if;

  if p_medio_pago = 'fiado' and p_cliente_id is null then
    raise exception 'Una venta fiada necesita un cliente';
  end if;

  -- Bloquear la fila impide que la caja se cierre a mitad de una venta.
  perform 1
  from caja_diaria
  where fecha = (now() at time zone 'America/Santiago')::date
  and estado = 'abierta'
  for share;

  if not found then
    raise exception 'No hay una caja abierta hoy. Abre la caja antes de vender';
  end if;

  if p_cotizacion_id is not null then
    -- Bloquearla impide venderla dos veces a la vez.
    select * into v_cotizacion
    from cotizaciones
    where id = p_cotizacion_id
    for update;

    if not found then
      raise exception 'Cotización no encontrada';
    end if;

    if exists (select 1 from ventas where id = v_cotizacion.venta_id and estado = 'completada') then
      raise exception 'Esta cotización ya se vendió';
    end if;

    -- Mientras no venza, se respetan los precios cotizados.
    if v_cotizacion.vence >= (now() at time zone 'America/Santiago')::date
      and v_cotizacion.tipo_precio = p_tipo_precio
    then
      v_precios_de := p_cotizacion_id;
    end if;
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_cantidad := (v_item->>'cantidad')::numeric;

    select * into v_producto
    from productos
    where id = (v_item->>'producto_id')::uuid
    and activo = true
    for update;

    if not found then
      raise exception 'Producto no encontrado: %', v_item->>'producto_id';
    end if;

    if v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    if v_producto.unidad = 'unidad' and v_cantidad <> trunc(v_cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
    end if;

    -- El precio sale siempre de la base, nunca de lo que envía el navegador.
    v_precio_hoy := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    -- El precio cotizado vale hasta la cantidad cotizada. Lo demás va en otra línea, al de hoy.
    select precio_unitario, least(cantidad, v_cantidad) into v_precio_cotizado, v_cotizada
    from detalle_cotizaciones
    where cotizacion_id = v_precios_de and producto_id = v_producto.id;
    v_cotizada := coalesce(v_cotizada, 0);

    for v_linea in
      select *
      from (values (v_cotizada, v_precio_cotizado, true), (v_cantidad - v_cotizada, v_precio_hoy, false))
        as l(cantidad, precio, cotizada)
      where l.cantidad > 0
    loop
      -- Un precio en cero es un dato que falta, no un regalo.
      if v_linea.precio <= 0 then
        raise exception '"%" no tiene precio %', v_producto.nombre, p_tipo_precio;
      end if;

      -- Cada línea se redondea al peso, igual que en la pantalla de venta.
      v_subtotal := v_subtotal + round(v_linea.cantidad * v_linea.precio);
      if v_linea.cotizada then
        v_subtotal_cotizado := v_subtotal_cotizado + round(v_linea.cantidad * v_linea.precio);
      end if;
      v_lineas := v_lineas || jsonb_build_object(
        'producto_id', v_producto.id,
        'cantidad', v_linea.cantidad,
        'precio', v_linea.precio,
        'sin_stock', coalesce((v_item->>'sin_stock')::boolean, false)
      );
    end loop;
  end loop;

  -- Un total así solo puede ser un error al escribir la cantidad.
  if v_subtotal > 99999999 then
    raise exception 'El total no puede pasar de $99.999.999. Revisa las cantidades';
  end if;

  -- El descuento de la cotización es por lo cotizado, no por lo que se agregue después.
  v_base_descuento := case
    when v_precios_de is not null
      and v_cotizacion.descuento_tipo = p_descuento_tipo
      and v_cotizacion.descuento_valor = p_descuento_valor
    then v_subtotal_cotizado
    else v_subtotal
  end;

  if p_descuento_tipo = 'percent' then
    v_descuento_monto := round(v_base_descuento * least(p_descuento_valor, 100) / 100);
  elsif p_descuento_tipo = 'fixed' then
    v_descuento_monto := least(round(p_descuento_valor), v_base_descuento);
  end if;

  v_total := greatest(v_subtotal - v_descuento_monto, 0);

  if p_total_esperado is not null and p_total_esperado <> v_total then
    raise exception 'Los precios cambiaron. Revisa el total antes de cobrar';
  end if;

  if p_medio_pago = 'fiado' and v_total = 0 then
    raise exception 'No hay nada que fiar: el total es cero';
  end if;

  -- Solo se redondea lo que se paga en efectivo.
  if p_medio_pago in ('efectivo', 'mixto') then
    v_en_efectivo := v_total - case when p_medio_pago = 'mixto' then coalesce(p_monto_tarjeta, 0) else 0 end;
    v_efectivo := redondear_efectivo(v_en_efectivo);

    if p_medio_pago = 'mixto'
      and (p_monto_tarjeta is null or p_monto_tarjeta <= 0 or p_monto_tarjeta <> trunc(p_monto_tarjeta) or v_efectivo <= 0)
    then
      raise exception 'El pago mixto necesita una parte con tarjeta y otra en efectivo';
    end if;

    if p_monto_recibido < v_efectivo then
      raise exception 'El efectivo recibido no alcanza';
    end if;

    v_vuelto := p_monto_recibido - v_efectivo;
  end if;

  insert into ventas (
    cliente_id,
    subtotal,
    descuento_tipo,
    descuento_valor,
    descuento_monto,
    total,
    medio_pago,
    monto_recibido,
    vuelto,
    usuario_id,
    usuario_nombre,
    monto_tarjeta,
    redondeo
  )
  values (
    p_cliente_id,
    v_subtotal,
    p_descuento_tipo,
    p_descuento_valor,
    v_descuento_monto,
    v_total,
    p_medio_pago,
    p_monto_recibido,
    v_vuelto,
    p_usuario_id,
    p_usuario_nombre,
    case when p_medio_pago = 'mixto' then p_monto_tarjeta else 0 end,
    v_efectivo - v_en_efectivo
  )
  returning id into v_venta_id;

  for v_item in select * from jsonb_array_elements(v_lineas)
  loop
    v_cantidad := (v_item->>'cantidad')::numeric;

    select * into v_producto
    from productos
    where id = (v_item->>'producto_id')::uuid
    for update;

    -- Lo que falta en el stock se vende solo si quien atiende confirmó que lo tiene.
    v_sin_stock := greatest(v_cantidad - greatest(v_producto.stock, 0), 0);
    if v_sin_stock > 0 and not (v_item->>'sin_stock')::boolean then
      raise exception 'Stock insuficiente para %', v_producto.nombre;
    end if;

    update productos
    set stock = stock - v_cantidad
    where id = v_producto.id;

    insert into detalle_ventas (
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      precio_compra_unitario,
      total,
      sin_stock
    )
    values (
      v_venta_id,
      v_producto.id,
      v_cantidad,
      (v_item->>'precio')::numeric,
      v_producto.precio_compra,
      round(v_cantidad * (v_item->>'precio')::numeric),
      v_sin_stock
    );
  end loop;

  if p_medio_pago = 'fiado' then
    insert into fiados (venta_id, cliente_id, saldo_pendiente)
    values (v_venta_id, p_cliente_id, v_total);
  end if;

  update cotizaciones
  set venta_id = v_venta_id
  where id = p_cotizacion_id;

  return v_venta_id;
end;
$$ language plpgsql;

alter function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric, uuid) set search_path = public;

-- Una cotización no mueve stock ni dinero, y no necesita la caja abierta.
create or replace function crear_cotizacion(
  p_items jsonb,
  p_tipo_precio text,
  p_vence date,
  p_descuento_tipo text default 'none',
  p_descuento_valor numeric default 0,
  p_cliente_id uuid default null,
  p_total_esperado numeric default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_item record;
  v_producto productos%rowtype;
  v_cotizacion_id uuid;
  v_precio numeric;
  v_subtotal numeric := 0;
  v_descuento_monto numeric := 0;
begin
  if p_vence < (now() at time zone 'America/Santiago')::date then
    raise exception 'La fecha de vencimiento ya pasó';
  end if;

  insert into cotizaciones (
    cliente_id, vence, tipo_precio, subtotal, descuento_tipo, descuento_valor, total, usuario_id, usuario_nombre
  )
  values (
    p_cliente_id, p_vence, p_tipo_precio, 0, p_descuento_tipo, p_descuento_valor, 0, p_usuario_id, p_usuario_nombre
  )
  returning id into v_cotizacion_id;

  for v_item in
    select (valor->>'producto_id')::uuid as producto_id, (valor->>'cantidad')::numeric as cantidad, orden
    from jsonb_array_elements(p_items) with ordinality as i(valor, orden)
  loop
    select * into v_producto
    from productos
    where id = v_item.producto_id
    and activo = true;

    if not found then
      raise exception 'Producto no encontrado: %', v_item.producto_id;
    end if;

    if v_producto.unidad = 'unidad' and v_item.cantidad <> trunc(v_item.cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
    end if;

    v_precio := case p_tipo_precio
      when 'mayorista' then v_producto.precio_venta_mayorista
      else v_producto.precio_venta_minorista
    end;

    if v_precio <= 0 then
      raise exception '"%" no tiene precio %', v_producto.nombre, p_tipo_precio;
    end if;

    insert into detalle_cotizaciones (
      cotizacion_id, orden, producto_id, nombre, unidad, cantidad, precio_unitario, total
    )
    values (
      v_cotizacion_id, v_item.orden, v_producto.id, v_producto.nombre, v_producto.unidad, v_item.cantidad,
      v_precio, round(v_item.cantidad * v_precio)
    );
    v_subtotal := v_subtotal + round(v_item.cantidad * v_precio);
  end loop;

  -- Los mismos cálculos que procesar_venta.
  if p_descuento_tipo = 'percent' then
    v_descuento_monto := round(v_subtotal * least(p_descuento_valor, 100) / 100);
  elsif p_descuento_tipo = 'fixed' then
    v_descuento_monto := least(round(p_descuento_valor), v_subtotal);
  end if;

  if p_total_esperado is not null and p_total_esperado <> v_subtotal - v_descuento_monto then
    raise exception 'Los precios cambiaron. Revisa el total antes de cotizar';
  end if;

  update cotizaciones
  set subtotal = v_subtotal,
      descuento_monto = v_descuento_monto,
      total = v_subtotal - v_descuento_monto
  where id = v_cotizacion_id;

  return v_cotizacion_id;
end;
$$ language plpgsql;

alter function crear_cotizacion(jsonb, text, date, text, numeric, uuid, numeric, uuid, text) set search_path = public;
revoke execute on function crear_cotizacion(jsonb, text, date, text, numeric, uuid, numeric, uuid, text) from public;

create or replace function anular_venta(
  p_venta_id uuid,
  p_motivo text default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null,
  p_devolver_efectivo boolean default true
)
returns void as $$
declare
  v_detalle record;
  v_venta ventas%rowtype;
  v_caja_id uuid;
begin
  update ventas
  set estado = 'anulada'
  where id = p_venta_id
  and estado = 'completada'
  returning * into v_venta;

  if not found then
    raise exception 'Venta no encontrada o ya anulada';
  end if;

  if exists (select 1 from devoluciones where venta_id = p_venta_id) then
    raise exception 'La venta ya tiene devoluciones: devuelve los productos que quedan';
  end if;

  -- Bloquea la deuda antes de mirar los abonos, para que no entre uno a la vez.
  perform 1 from fiados where venta_id = p_venta_id for update;

  if exists (
    select 1
    from abonos_fiados
    join fiados on fiados.id = abonos_fiados.fiado_id
    where fiados.venta_id = p_venta_id
    and abonos_fiados.anulado_at is null
  ) then
    raise exception 'La venta tiene abonos registrados: usa «Devolver productos»';
  end if;

  update fiados
  set estado = 'anulado',
      saldo_pendiente = 0
  where venta_id = p_venta_id;

  for v_detalle in
    select producto_id, cantidad
    from detalle_ventas
    where venta_id = p_venta_id
  loop
    update productos
    set stock = stock + v_detalle.cantidad
    where id = v_detalle.producto_id;
  end loop;

  insert into devoluciones (venta_id, motivo, usuario_id, usuario_nombre)
  values (p_venta_id, p_motivo, p_usuario_id, p_usuario_nombre);

  -- Si la caja de esa venta sigue abierta, al anularla deja de sumar ahí. Si ya
  -- se cerró, el efectivo que se devuelve sale de la caja de hoy.
  if p_devolver_efectivo and v_venta.pago_efectivo > 0
    and not exists (
      select 1
      from caja_diaria
      where fecha = (v_venta.fecha at time zone 'America/Santiago')::date
      and estado = 'abierta'
    )
  then
    select id into v_caja_id
    from caja_diaria
    where fecha = (now() at time zone 'America/Santiago')::date
    and estado = 'abierta'
    for share;

    if v_caja_id is null then
      raise exception 'Para devolver el efectivo, la caja de hoy tiene que estar abierta';
    end if;

    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (
      v_caja_id,
      'retiro',
      v_venta.pago_efectivo,
      'Devolución de la venta #' || left(v_venta.id::text, 8),
      p_usuario_nombre
    );
  end if;
end;
$$ language plpgsql;

alter function anular_venta(uuid, text, uuid, text, boolean) set search_path = public;

-- Cuánto se devuelve y por dónde, sin guardar nada. La usan la pantalla, para mostrarlo
-- antes de confirmar, y `devolver_productos`. Calcula sobre lo acumulado de la venta:
-- así, al devolverla por partes, la suma es justo lo que se pagó.
create or replace function calcular_devolucion(
  p_venta_id uuid,
  p_items jsonb,
  p_medio text default 'efectivo',
  out monto numeric,
  out efectivo numeric,
  out otro numeric,
  out deuda numeric
)
as $$
declare
  v_venta ventas%rowtype;
  v_item record;
  v_fiado_id uuid;
  v_saldo numeric;
  v_bruto numeric;
  v_pagado_otro numeric;
  v_previo record;
begin
  select * into v_venta from ventas where id = p_venta_id and estado = 'completada';
  if not found then
    raise exception 'Venta no encontrada o ya anulada';
  end if;

  select coalesce(sum(total_devuelto), 0) into v_bruto from detalle_ventas where venta_id = p_venta_id;

  for v_item in
    select i.cantidad, d.id, d.cantidad as vendida, d.cantidad_devuelta, d.total, d.total_devuelto, p.nombre, p.unidad
    from (
      select (e->>'detalle_id')::uuid as detalle_id, sum((e->>'cantidad')::numeric) as cantidad
      from jsonb_array_elements(p_items) e
      group by 1
    ) i
    left join detalle_ventas d on d.id = i.detalle_id and d.venta_id = p_venta_id
    left join productos p on p.id = d.producto_id
  loop
    if v_item.id is null then
      raise exception 'El producto no es de esta venta';
    end if;

    if v_item.cantidad is null or v_item.cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    if v_item.unidad = 'unidad' and v_item.cantidad <> trunc(v_item.cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_item.nombre;
    end if;

    if v_item.cantidad > v_item.vendida - v_item.cantidad_devuelta then
      raise exception 'Solo quedan % de "%" por devolver',
        trim_scale(v_item.vendida - v_item.cantidad_devuelta), v_item.nombre;
    end if;

    v_bruto := v_bruto - v_item.total_devuelto
      + round(v_item.total * (v_item.cantidad_devuelta + v_item.cantidad) / v_item.vendida);
  end loop;

  -- Si la venta tuvo descuento, se devuelve lo que de verdad se pagó.
  monto := coalesce(round(v_bruto * v_venta.total / nullif(v_venta.subtotal, 0)), 0) - v_venta.devuelto;

  -- Primero baja la deuda. Lo que sobra es plata que el cliente ya había pagado.
  select id, saldo_pendiente into v_fiado_id, v_saldo from fiados where venta_id = p_venta_id;
  deuda := least(monto, coalesce(v_saldo, 0));

  select
    coalesce(sum(d.monto - d.monto_otro - d.monto_deuda), 0) as en_efectivo,
    coalesce(sum(d.monto_efectivo), 0) as efectivo,
    coalesce(sum(d.monto_otro) filter (where d.medio_otro = p_medio), 0) as otro
  into v_previo
  from devoluciones d
  where d.venta_id = p_venta_id;

  -- Por tarjeta o transferencia vuelve, como máximo, lo que entró por ahí.
  v_pagado_otro := case
    when p_medio = 'tarjeta' then v_venta.pago_tarjeta
    when p_medio = 'transferencia' and v_venta.medio_pago = 'transferencia' then v_venta.total
    else 0
  end;
  if p_medio <> 'efectivo' then
    v_pagado_otro := v_pagado_otro + coalesce(
      (select sum(a.monto) from abonos_fiados a where a.fiado_id = v_fiado_id and a.medio_pago = p_medio and a.anulado_at is null), 0
    );
  end if;
  otro := least(monto - deuda, greatest(v_pagado_otro - v_previo.otro, 0));

  efectivo := redondear_efectivo(v_previo.en_efectivo + monto - deuda - otro) - v_previo.efectivo;
end;
$$ language plpgsql;

alter function calcular_devolucion(uuid, jsonb, text) set search_path = public;

create or replace function devolver_productos(
  p_venta_id uuid,
  p_items jsonb,
  p_medio text default 'efectivo',
  p_motivo text default null,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_venta ventas%rowtype;
  v_monto record;
  v_item record;
  v_devolucion_id uuid;
  v_caja_id uuid;
  v_total_nuevo numeric;
begin
  -- Bloquea la venta y su deuda, para que no entre otra devolución ni un abono a la vez.
  select * into v_venta from ventas where id = p_venta_id for update;
  perform 1 from fiados where venta_id = p_venta_id for update;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige al menos un producto para devolver';
  end if;

  select * into v_monto from calcular_devolucion(p_venta_id, p_items, p_medio);

  insert into devoluciones (
    venta_id, motivo, usuario_id, usuario_nombre, monto, monto_efectivo, monto_otro, medio_otro, monto_deuda
  )
  values (
    p_venta_id, p_motivo, p_usuario_id, p_usuario_nombre, v_monto.monto, v_monto.efectivo, v_monto.otro,
    case when v_monto.otro > 0 then p_medio end, v_monto.deuda
  )
  returning id into v_devolucion_id;

  for v_item in
    select d.*, i.devolver
    from (
      select (e->>'detalle_id')::uuid as detalle_id, sum((e->>'cantidad')::numeric) as devolver
      from jsonb_array_elements(p_items) e
      group by 1
    ) i
    join detalle_ventas d on d.id = i.detalle_id
    order by d.producto_id
  loop
    v_total_nuevo := round(v_item.total * (v_item.cantidad_devuelta + v_item.devolver) / v_item.cantidad);

    update detalle_ventas
    set cantidad_devuelta = cantidad_devuelta + v_item.devolver,
        total_devuelto = v_total_nuevo
    where id = v_item.id;

    insert into detalle_devoluciones (devolucion_id, detalle_venta_id, cantidad, total)
    values (v_devolucion_id, v_item.id, v_item.devolver, v_total_nuevo - v_item.total_devuelto);

    update productos set stock = stock + v_item.devolver where id = v_item.producto_id;
  end loop;

  update ventas set devuelto = devuelto + v_monto.monto where id = p_venta_id;

  update fiados
  set saldo_pendiente = saldo_pendiente - v_monto.deuda,
      estado = case
        when v_venta.devuelto + v_monto.monto = v_venta.total then 'anulado'
        when saldo_pendiente = v_monto.deuda then 'pagado'
        else estado
      end
  where venta_id = p_venta_id;

  -- El efectivo sale de la caja de hoy, aunque la venta sea de otro día.
  if v_monto.efectivo > 0 then
    select id into v_caja_id
    from caja_diaria
    where fecha = (now() at time zone 'America/Santiago')::date
    and estado = 'abierta'
    for share;

    if v_caja_id is null then
      raise exception 'Para devolver el efectivo, la caja de hoy tiene que estar abierta';
    end if;

    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (
      v_caja_id,
      'retiro',
      v_monto.efectivo,
      'Devolución de la venta #' || left(p_venta_id::text, 8),
      p_usuario_nombre
    );
  end if;

  return v_devolucion_id;
end;
$$ language plpgsql;

alter function devolver_productos(uuid, jsonb, text, text, uuid, text) set search_path = public;

-- Reparte un pago entre las deudas de la lista, en ese orden.
create or replace function repartir_abono(
  p_fiados uuid[],
  p_monto numeric,
  p_medio_pago text,
  p_notas text,
  p_usuario text,
  p_pago_id uuid,
  p_fecha timestamptz default now()
)
returns void as $$
declare
  v_fiado record;
  v_total numeric;
  v_mayor uuid;
  v_redondeo numeric := 0;
  v_resto numeric;
  v_deuda numeric;
begin
  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto del abono debe ser mayor a cero';
  end if;

  perform 1 from fiados where id = any(p_fiados) order by id for update;

  select sum(saldo_pendiente), (array_agg(id order by saldo_pendiente desc))[1]
  into v_total, v_mayor
  from fiados
  where id = any(p_fiados) and estado = 'pendiente';

  -- El saldo completo en efectivo se paga redondeado: los pesos sueltos no quedan como
  -- deuda. La diferencia se anota en la deuda más grande.
  if p_medio_pago = 'efectivo' and p_monto = redondear_efectivo(v_total) then
    v_redondeo := p_monto - v_total;
  elsif v_total is null or p_monto > v_total then
    raise exception 'El abono supera el saldo pendiente';
  end if;
  v_resto := p_monto - v_redondeo;

  for v_fiado in
    select id, saldo_pendiente
    from fiados
    where id = any(p_fiados) and estado = 'pendiente'
    order by array_position(p_fiados, id)
  loop
    exit when v_resto <= 0;
    v_deuda := least(v_fiado.saldo_pendiente, v_resto);
    v_resto := v_resto - v_deuda;

    insert into abonos_fiados (fiado_id, monto, monto_deuda, notas, medio_pago, usuario, pago_id, fecha)
    values (
      v_fiado.id,
      v_deuda + case when v_fiado.id = v_mayor then v_redondeo else 0 end,
      v_deuda,
      nullif(trim(p_notas), ''),
      p_medio_pago,
      p_usuario,
      p_pago_id,
      p_fecha
    );

    update fiados
    set saldo_pendiente = saldo_pendiente - v_deuda,
        estado = case when saldo_pendiente = v_deuda then 'pagado' else estado end
    where id = v_fiado.id;
  end loop;
end;
$$ language plpgsql;

alter function repartir_abono(uuid[], numeric, text, text, text, uuid, timestamptz) set search_path = public;
revoke execute on function repartir_abono(uuid[], numeric, text, text, text, uuid, timestamptz) from public;

create or replace function cobrar_fiados(
  p_cliente_id uuid,
  p_fiados uuid[],
  p_monto numeric,
  p_notas text,
  p_usuario text,
  p_medio_pago text
)
returns uuid as $$
declare
  v_pago_id uuid := gen_random_uuid();
  v_caja_id uuid;
begin
  perform repartir_abono(p_fiados, p_monto, p_medio_pago, p_notas, p_usuario, v_pago_id);

  -- Solo el efectivo entra a la caja: contar una transferencia la descuadraría.
  if p_medio_pago = 'efectivo' then
    select id into v_caja_id
    from caja_diaria
    where fecha = (now() at time zone 'America/Santiago')::date
    and estado = 'abierta'
    for share;

    if v_caja_id is null then
      raise exception 'No hay una caja abierta hoy para registrar el abono';
    end if;

    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (
      v_caja_id,
      'ingreso',
      p_monto,
      'Abono fiado - ' || coalesce((select razon_social from clientes where id = p_cliente_id), 'Cliente'),
      p_usuario
    );
  end if;

  return v_pago_id;
end;
$$ language plpgsql;

alter function cobrar_fiados(uuid, uuid[], numeric, text, text, text) set search_path = public;
revoke execute on function cobrar_fiados(uuid, uuid[], numeric, text, text, text) from public;

create or replace function registrar_abono(
  p_fiado_id uuid,
  p_monto numeric,
  p_notas text default null,
  p_usuario text default null,
  p_medio_pago text default 'efectivo'
)
returns uuid as $$
declare
  v_fiado fiados%rowtype;
  v_pago_id uuid;
begin
  select * into v_fiado from fiados where id = p_fiado_id for update;

  if not found then
    raise exception 'Fiado no encontrado';
  end if;

  if v_fiado.estado <> 'pendiente' then
    raise exception 'El fiado no está pendiente';
  end if;

  v_pago_id := cobrar_fiados(v_fiado.cliente_id, array[p_fiado_id], p_monto, p_notas, p_usuario, p_medio_pago);
  return (select id from abonos_fiados where pago_id = v_pago_id);
end;
$$ language plpgsql;

alter function registrar_abono(uuid, numeric, text, text, text) set search_path = public;

-- Un solo pago para todo lo que debe el cliente, desde lo más antiguo.
create or replace function registrar_abono_cliente(
  p_cliente_id uuid,
  p_monto numeric,
  p_notas text default null,
  p_usuario text default null,
  p_medio_pago text default 'efectivo'
)
returns uuid as $$
declare
  v_fiados uuid[];
begin
  select array_agg(id order by fecha, id) into v_fiados
  from fiados
  where cliente_id = p_cliente_id and estado = 'pendiente';

  if v_fiados is null then
    raise exception 'El cliente no tiene deuda pendiente';
  end if;

  return cobrar_fiados(p_cliente_id, v_fiados, p_monto, p_notas, p_usuario, p_medio_pago);
end;
$$ language plpgsql;

alter function registrar_abono_cliente(uuid, numeric, text, text, text) set search_path = public;
revoke execute on function registrar_abono_cliente(uuid, numeric, text, text, text) from public;

-- Anula un pago mal registrado y, si `p_monto` es mayor que cero, anota el correcto en
-- su lugar, con la fecha del original.
create or replace function corregir_abono(
  p_pago_id uuid,
  p_monto numeric,
  p_medio_pago text,
  p_motivo text default null,
  p_usuario text default null
)
returns uuid as $$
declare
  v_fiados uuid[];
  v_pago record;
  v_caja caja_diaria%rowtype;
  v_cliente_id uuid;
  v_descripcion text;
  v_saldo numeric;
  v_pago_nuevo uuid;
begin
  if p_monto is null or p_monto < 0 then
    raise exception 'El monto correcto debe ser cero o más';
  end if;

  perform 1
  from fiados
  where id in (select fiado_id from abonos_fiados where pago_id = p_pago_id)
  order by id
  for update;

  select array_agg(f.id order by f.fecha, f.id), (array_agg(f.cliente_id))[1]
  into v_fiados, v_cliente_id
  from abonos_fiados a
  join fiados f on f.id = a.fiado_id
  where a.pago_id = p_pago_id and a.anulado_at is null;

  if v_fiados is null then
    raise exception 'El abono no existe o ya se corrigió';
  end if;

  if exists (
    select 1
    from devoluciones d
    join fiados f on f.venta_id = d.venta_id
    where f.id = any(v_fiados) and d.monto > d.monto_deuda
  ) then
    raise exception 'Ya se devolvió plata de esta venta: el abono no se puede corregir';
  end if;

  select sum(monto) as monto, min(medio_pago) as medio, min(notas) as notas, min(fecha) as fecha
  into v_pago
  from abonos_fiados
  where pago_id = p_pago_id;

  -- El efectivo se corrige en la caja del día en que se recibió. Si es de otro día y ya
  -- se cerró, el error quedó como faltante o sobrante en ese cierre: no se toca ninguna.
  if v_pago.medio = 'efectivo' or (p_monto > 0 and p_medio_pago = 'efectivo') then
    select * into v_caja
    from caja_diaria
    where fecha = (v_pago.fecha at time zone 'America/Santiago')::date
    for share;

    if v_caja.estado = 'cerrada' and v_caja.fecha = (now() at time zone 'America/Santiago')::date then
      raise exception 'La caja de hoy está cerrada: reábrela para corregir un abono en efectivo';
    end if;
  end if;

  update fiados f
  set saldo_pendiente = f.saldo_pendiente + a.monto_deuda,
      estado = 'pendiente'
  from abonos_fiados a
  where a.pago_id = p_pago_id and a.fiado_id = f.id;

  update abonos_fiados
  set anulado_at = now(),
      anulado_por = p_usuario,
      anulado_motivo = nullif(trim(p_motivo), '')
  where pago_id = p_pago_id;

  v_descripcion := 'Corrección de abono - ' || coalesce((select razon_social from clientes where id = v_cliente_id), 'Cliente');

  if v_pago.medio = 'efectivo' and v_caja.estado = 'abierta' then
    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (v_caja.id, 'retiro', v_pago.monto, v_descripcion, p_usuario);
  end if;

  if p_monto = 0 then
    return null;
  end if;

  -- Si lo recibido era más que esas deudas, sigue con las otras del cliente.
  select sum(saldo_pendiente) into v_saldo from fiados where id = any(v_fiados);
  if p_monto > v_saldo and not (p_medio_pago = 'efectivo' and p_monto = redondear_efectivo(v_saldo)) then
    v_fiados := v_fiados || coalesce(
      (
        select array_agg(id order by fecha, id)
        from fiados
        where cliente_id = v_cliente_id and estado = 'pendiente' and id <> all(v_fiados)
      ),
      '{}'
    );
  end if;

  v_pago_nuevo := gen_random_uuid();
  perform repartir_abono(v_fiados, p_monto, p_medio_pago, v_pago.notas, p_usuario, v_pago_nuevo, v_pago.fecha);

  if p_medio_pago = 'efectivo' and v_caja.estado = 'abierta' then
    insert into movimientos_caja (caja_id, tipo, monto, descripcion, usuario)
    values (v_caja.id, 'ingreso', p_monto, v_descripcion, p_usuario);
  end if;

  return v_pago_nuevo;
end;
$$ language plpgsql;

alter function corregir_abono(uuid, numeric, text, text, text) set search_path = public;
revoke execute on function corregir_abono(uuid, numeric, text, text, text) from public;

create or replace function registrar_ingreso(
  p_proveedor_id uuid,
  p_items jsonb,
  p_fecha date default null,
  p_numero_documento text default null,
  p_notas text default null
)
returns uuid as $$
declare
  v_item jsonb;
  v_producto productos%rowtype;
  v_producto_id uuid;
  v_cantidad numeric;
  v_costo numeric(12, 2);
  v_total_linea numeric;
  v_total numeric := 0;
  v_fecha timestamptz := now();
  v_compra_id uuid;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'El ingreso no contiene productos';
  end if;

  perform 1 from proveedores where id = p_proveedor_id;
  if not found then
    raise exception 'Proveedor no encontrado';
  end if;

  -- Una fecha distinta de hoy se guarda al mediodía de Chile, para que no
  -- cambie de día al convertirla desde o hacia UTC.
  if p_fecha <> (now() at time zone 'America/Santiago')::date then
    v_fecha := (p_fecha + time '12:00') at time zone 'America/Santiago';
  end if;

  -- Bloquea los productos siempre en el mismo orden, para que dos ingresos
  -- simultáneos no se queden esperando entre sí.
  perform 1
  from productos
  where id in (
    select (item->>'producto_id')::uuid from jsonb_array_elements(p_items) as item
  )
  order by id
  for update;

  insert into compras (proveedor_id, fecha, numero_documento, notas)
  values (
    p_proveedor_id,
    v_fecha,
    nullif(trim(p_numero_documento), ''),
    nullif(trim(p_notas), '')
  )
  returning id into v_compra_id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::numeric;
    v_costo := (v_item->>'costo_unitario')::numeric;

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    if v_costo is null or v_costo < 0 then
      raise exception 'El costo unitario no puede ser negativo';
    end if;

    update productos
    set stock = stock + v_cantidad,
        precio_compra = case when v_costo > 0 then v_costo else precio_compra end
    where id = v_producto_id
    returning * into v_producto;

    if not found then
      raise exception 'Producto no encontrado: %', v_item->>'producto_id';
    end if;

    if v_producto.unidad = 'unidad' and v_cantidad <> trunc(v_cantidad) then
      raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
    end if;

    v_total_linea := round(v_cantidad * v_costo, 2);

    insert into detalle_compras (compra_id, producto_id, cantidad, costo_unitario, total)
    values (v_compra_id, v_producto_id, v_cantidad, v_costo, v_total_linea);

    if v_costo > 0 then
      insert into historial_precios_compra (producto_id, proveedor_id, precio_compra, fecha)
      values (v_producto_id, p_proveedor_id, v_costo, v_fecha);
    end if;

    v_total := v_total + v_total_linea;
  end loop;

  update compras set total = v_total where id = v_compra_id;

  return v_compra_id;
end;
$$ language plpgsql;

alter function registrar_ingreso(uuid, jsonb, date, text, text) set search_path = public;

-- PostgreSQL permite ejecutar funciones nuevas a PUBLIC (todos los roles), por
-- eso no basta con revocar a cada rol por separado.
revoke execute on function registrar_ingreso(uuid, jsonb, date, text, text) from public;

revoke execute on function procesar_venta(jsonb, text, text, text, numeric, uuid, numeric, numeric, uuid, text, numeric, uuid) from public;
revoke execute on function anular_venta(uuid, text, uuid, text, boolean) from public;
revoke execute on function calcular_devolucion(uuid, jsonb, text) from public;
revoke execute on function devolver_productos(uuid, jsonb, text, text, uuid, text) from public;
revoke execute on function registrar_abono(uuid, numeric, text, text, text) from public;

create or replace function ajustar_stock(
  p_producto_id uuid,
  p_stock_visto numeric,
  p_stock_contado numeric,
  p_motivo text,
  p_usuario_id uuid default null,
  p_usuario_nombre text default null
)
returns uuid as $$
declare
  v_producto productos%rowtype;
  v_ajuste_id uuid;
begin
  if p_stock_contado is null or p_stock_contado < 0 then
    raise exception 'El stock contado no puede ser negativo';
  end if;

  if nullif(trim(p_motivo), '') is null then
    raise exception 'El motivo es obligatorio';
  end if;

  select * into v_producto
  from productos
  where id = p_producto_id
  for update;

  if not found then
    raise exception 'Producto no encontrado';
  end if;

  if v_producto.stock is distinct from p_stock_visto then
    raise exception 'El stock cambió a % mientras ajustabas. Vuelve a contar', trim_scale(v_producto.stock);
  end if;

  if v_producto.unidad = 'unidad' and p_stock_contado <> trunc(p_stock_contado) then
    raise exception '"%" se maneja en unidades enteras', v_producto.nombre;
  end if;

  update productos
  set stock = p_stock_contado
  where id = p_producto_id;

  insert into ajustes_stock (
    producto_id, stock_anterior, stock_nuevo, motivo, usuario_id, usuario_nombre
  )
  values (
    p_producto_id, v_producto.stock, p_stock_contado, trim(p_motivo), p_usuario_id, p_usuario_nombre
  )
  returning id into v_ajuste_id;

  return v_ajuste_id;
end;
$$ language plpgsql;

alter function ajustar_stock(uuid, numeric, numeric, text, uuid, text) set search_path = public;

revoke execute on function ajustar_stock(uuid, numeric, numeric, text, uuid, text) from public;

insert into categorias (nombre)
values
  ('Herramientas'),
  ('Construcción'),
  ('Pintura'),
  ('Eléctrico'),
  ('Plomería')
on conflict (nombre) do nothing;

insert into impresora default values on conflict (id) do nothing;
