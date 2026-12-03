import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { LEGAL_PAGES_VISIBLE } from '@/lib/legal'
import {
  Annex,
  Flag,
  LegalShell,
  PENDING,
  Section,
  Todo,
  type TocItem,
} from '../_components/LegalShell'

export const metadata: Metadata = {
  title: 'Términos y condiciones · AutoKufe',
  description:
    'Qué hace AutoKufe, qué no hace, cómo funcionan la cuenta, la prueba, el pago y la cancelación, y hasta dónde respondemos.',
}

const TOC: TocItem[] = [
  { id: 'quien', label: 'Quién presta el servicio' },
  { id: 'que-hace', label: 'Qué hace y qué no hace' },
  { id: 'cuenta', label: 'Tu cuenta' },
  { id: 'prueba', label: 'La prueba gratis' },
  { id: 'precios', label: 'Precios y pago' },
  { id: 'renovacion', label: 'Renovación y cancelación' },
  { id: 'retracto', label: 'Retracto y devoluciones' },
  { id: 'disponibilidad', label: 'Disponibilidad' },
  { id: 'uso', label: 'Uso correcto' },
  { id: 'responsabilidad', label: 'Hasta dónde respondemos' },
  { id: 'reclamos', label: 'Reclamos' },
  { id: 'cambios', label: 'Cambios' },
  { id: 'ley', label: 'Ley aplicable' },
]

export default function TerminosPage() {
  if (!LEGAL_PAGES_VISIBLE) notFound()
  return (
    <LegalShell
      current="terminos"
      kicker="Condiciones generales del servicio"
      title={
        <>
          Términos y <em>condiciones</em>
        </>
      }
      lede={
        <>
          Esto es el contrato entre vos y AutoKufe. Está escrito para que lo entiendas sin abogado:
          cada sección dice primero qué pasa en la práctica, y donde hace falta precisión jurídica la
          dejamos aparte, en un recuadro.
        </>
      }
      toc={TOC}
    >
      <Section id="quien" n={1} title="Quién presta el servicio">
        <p>
          AutoKufe es operado por una persona natural domiciliada en Colombia. No es una sociedad, y
          cuando lo sea lo diremos acá.
        </p>
        <table>
          <tbody>
            <tr>
              <td>Titular</td>
              <td>
                <Todo>{PENDING.legalName}</Todo>
              </td>
            </tr>
            <tr>
              <td>NIT / cédula</td>
              <td>
                <Todo>{PENDING.taxId}</Todo>
              </td>
            </tr>
            <tr>
              <td>Notificaciones</td>
              <td>
                <Todo>{PENDING.address}</Todo>
              </td>
            </tr>
            <tr>
              <td>Teléfono</td>
              <td>
                <Todo>{PENDING.phone}</Todo>
              </td>
            </tr>
            <tr>
              <td>Correo</td>
              <td>
                <Todo>{PENDING.email}</Todo>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          Los datos marcados en amarillo todavía no están publicados. Preferimos que se vea el hueco
          que poner un dato inventado.
        </p>
        <Annex label="Por qué pedimos estos datos la ley">
          <p>
            El artículo 50 literal a) de la Ley 1480 de 2011 obliga a quien ofrece productos por
            medios electrónicos a informar en todo momento su nombre o razón social, NIT, dirección
            de notificación judicial, teléfono y correo electrónico. El artículo 2.2.2.25.3.1 del
            Decreto 1074 de 2015 pide los mismos datos dentro de la política de tratamiento de
            datos.
          </p>
        </Annex>
      </Section>

      <Section id="que-hace" n={2} title="Qué hace AutoKufe y qué no hace">
        <p>Lo que hace, en orden:</p>
        <ol>
          <li>Subís el listado de documentos que te entrega la DIAN para un cliente tuyo.</li>
          <li>
            AutoKufe busca cada documento de ese listado en la consulta pública de documentos
            electrónicos de la DIAN y lo descarga.
          </li>
          <li>
            Con esos documentos arma un Excel con la información organizada para que vos la uses al
            declarar, y los formatos de Exógena que estén incluidos en tu plan.
          </li>
        </ol>
        <Flag label="Lo más importante de esta página">
          <p>
            <strong>AutoKufe no es la DIAN</strong> y no tiene con ella ningún vínculo, convenio,
            representación ni autorización. No somos un proveedor tecnológico autorizado, no
            validamos facturas y no presentamos nada ante la DIAN en tu nombre.
          </p>
          <p>
            <strong>AutoKufe no da asesoría tributaria ni contable.</strong> No certificamos, no
            auditamos y no emitimos opinión sobre nada. Convertimos en una hoja de cálculo documentos
            que vos ya tenés derecho a consultar. La clasificación que proponemos es un punto de
            partida que vos revisás: el contador responsable de lo que se declara seguís siendo vos.
          </p>
        </Flag>
        <p>
          Tampoco reemplaza tu criterio profesional en los casos que la norma deja abiertos. Cuando
          una celda sale de un valor por defecto o de una heurística, el Excel lo marca con color
          para que lo revises antes de usarlo.
        </p>
        <Annex>
          <p>
            La Ley 43 de 1990 reserva a los contadores públicos, o a quienes actúen bajo su
            responsabilidad, las actividades relacionadas con la ciencia contable y la asesoría
            tributaria. AutoKufe se abstiene de todas ellas: procesa y presenta información, y el
            contador usuario es quien ejerce el juicio profesional.
          </p>
        </Annex>
      </Section>

      <Section id="cuenta" n={3} title="Tu cuenta">
        <ul>
          <li>
            La cuenta es tuya y personal. Vos respondés por lo que se haga con tus credenciales.
          </li>
          <li>
            Si notás un acceso que no reconocés, avisanos y cambiamos las claves de inmediato. Si el
            problema estuvo en nuestros sistemas, lo decimos y lo tratamos como incidente de
            seguridad (ver la{' '}
            <Link href="/privacidad#incidentes">política de privacidad</Link>).
          </li>
          <li>
            Podés cerrar tu cuenta cuando quieras. Al cerrarla eliminamos los datos según lo que
            explica la{' '}
            <Link href="/tratamiento-datos#borrado">cláusula de tratamiento de datos</Link>.
          </li>
          <li>
            Podemos suspender una cuenta si se usa para algo ilegal, si intenta romper el servicio, o
            si no se paga. Antes de suspenderla te avisamos y te decimos qué hacer, salvo que la
            suspensión sea para evitar un daño inmediato.
          </li>
        </ul>
        <p>
          Al crear la cuenta y marcar la casilla de aceptación, aceptás estos términos. Guardamos
          qué versión del texto aceptaste y en qué fecha y hora. La casilla nunca viene marcada de
          antemano: tu silencio no cuenta como aceptación.
        </p>
        <Annex label="Por qué un clic alcanza">
          <p>
            La Ley 527 de 1999 reconoce efectos jurídicos y valor probatorio a los mensajes de datos
            (artículos 5, 10 y 11), admite que un requisito de &ldquo;por escrito&rdquo; se cumpla con
            un mensaje de datos accesible para consulta posterior (artículo 6), acepta como firma un
            método que identifique al emisor e indique su aprobación (artículo 7) y admite la
            formación del contrato por mensajes de datos (artículo 14). El artículo 48 de la Ley 1480
            de 2011 exige dejar prueba de la aceptación de las condiciones generales, y el artículo 50
            literal d) exige que la aceptación sea expresa, inequívoca y verificable, y prohíbe
            presumir la voluntad del consumidor o tomar su silencio como consentimiento.
          </p>
        </Annex>
      </Section>

      <Section id="prueba" n={4} title="La prueba gratis">
        <p>
          La prueba existe para que veas el Excel con datos tuyos antes de pagar. No pedimos tarjeta.
        </p>
        <table>
          <thead>
            <tr>
              <th>Qué incluye</th>
              <th>Límite</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Clientes</td>
              <td>1</td>
            </tr>
            <tr>
              <td>Documentos</td>
              <td>Hasta 200 aproximadamente</td>
            </tr>
            <tr>
              <td>Tarjeta</td>
              <td>No se pide</td>
            </tr>
            <tr>
              <td>Acceso</td>
              <td>Con tu correo y un código que te enviamos a ese correo</td>
            </tr>
            <tr>
              <td>Red</td>
              <td>
                Durante la prueba bloqueamos el acceso desde VPN y servidores proxy
                <span className="where">
                  Es para evitar abuso de la prueba. En las cuentas pagas no hay este bloqueo.
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          La prueba se presta &ldquo;como está&rdquo;. Si durante la prueba el servicio falla, te lo
          decimos, pero no genera indemnización.
        </p>
      </Section>

      <Section id="precios" n={5} title="Precios y pago">
        <ul>
          <li>
            El precio que ves en la página de precios es <strong>el total a pagar</strong>: no hay
            cargos escondidos ni costos adicionales por procesamiento.
          </li>
          <li>
            <strong>Hoy el precio no lleva IVA</strong>, porque quien opera AutoKufe no es responsable
            del impuesto sobre las ventas. Si eso cambia, el precio dirá cuánto es IVA, y te lo
            avisaremos antes de que aplique a tu siguiente cobro.
          </li>
          <li>Los planes son suscripciones mensuales o anuales, según el que elijas.</li>
          <li>
            El plan define cuántos clientes y cuántos documentos podés procesar. Si los pasás, te lo
            avisamos antes de cobrar algo distinto.
          </li>
        </ul>
        <Annex label="De dónde sale lo del IVA">
          <p>
            El parágrafo 3 del artículo 437 del Estatuto Tributario, modificado por el artículo 4 de
            la Ley 2010 de 2019, exime de registrarse como responsable del IVA a las personas
            naturales que presten servicios mientras cumplan la totalidad de seis condiciones, entre
            ellas tener ingresos brutos de la actividad inferiores a 3.500 UVT en el año anterior o
            en el año en curso. Esa es la situación de quien opera AutoKufe hoy. El literal c) del
            artículo 50 de la Ley 1480 de 2011 obliga a informar el precio total incluyendo todos los
            impuestos, costos y gastos.
          </p>
        </Annex>
      </Section>

      <Section id="renovacion" n={6} title="Renovación y cancelación">
        <ul>
          <li>
            La suscripción se renueva automáticamente al final de cada período, por otro período
            igual, salvo que la canceles antes de que termine.
          </li>
          <li>
            Podés cancelar desde tu cuenta, en cualquier momento, sin dar explicaciones y sin
            penalidad.
          </li>
          <li>
            La cancelación surte efecto <strong>al final del período que ya pagaste</strong>: seguís
            usando el servicio hasta ese día y después no se cobra más. No devolvemos la parte
            proporcional del período en curso, salvo en los casos de la sección siguiente o cuando el
            servicio no se pudo prestar por causas nuestras.
          </li>
          <li>Si cambiamos el precio, te avisamos antes de que aplique a tu siguiente renovación.</li>
        </ul>
        <p>
          Esta es nuestra regla contractual, no una obligación que la ley nos imponga: la decidimos
          así porque es la que entendemos más clara. Si una norma colombiana exige algo mejor para
          vos, vale la norma.
        </p>
      </Section>

      <Section id="retracto" n={7} title="Retracto y devoluciones">
        <p>
          Te damos derecho de retracto <strong>por 5 días hábiles</strong> contados desde el pago,
          siempre que todavía no hayas empezado a usar el plan (es decir, que no hayas corrido ningún
          trabajo con él). Si lo ejercés, se resuelve el contrato y te devolvemos todo lo pagado.
        </p>
        <ul>
          <li>
            La devolución se hace <strong>sobre el mismo medio de pago</strong> que usaste, en un
            plazo que no pasa de <strong>15 días calendario</strong> desde que lo pedís y nos das los
            datos que el proceso de devolución necesita.
          </li>
          <li>
            Para pedirlo alcanza con escribirnos al correo de contacto. No hay formulario especial ni
            requisitos adicionales.
          </li>
          <li>
            Si ya corriste trabajos con el plan, el retracto no aplica, pero podés cancelar en
            cualquier momento con la regla de la sección anterior.
          </li>
        </ul>
        <Annex label="Lo que estamos haciendo acá, dicho con precisión">
          <p>
            El artículo 47 de la Ley 1480 de 2011 reconoce el retracto al <em>consumidor</em> en
            ventas a distancia, por 5 días hábiles, con excepciones; entre ellas, los contratos de
            prestación de servicios cuya prestación ya comenzó con acuerdo del consumidor (numeral 1).
            El plazo de devolución del dinero en comercio electrónico es de 15 días calendario según
            el inciso modificado por el artículo 3 de la Ley 2439 de 2024.
          </p>
          <p>
            El numeral 3 del artículo 5 de la misma ley define al consumidor como quien adquiere para
            una necesidad propia, privada, familiar o doméstica, y empresarial{' '}
            <em>cuando no esté ligada intrínsecamente a su actividad económica</em>. Un contador que
            se suscribe a AutoKufe para su práctica profesional probablemente no encaje en esa
            definición, por lo que el Estatuto del Consumidor podría no aplicarle de pleno derecho.
            <strong>
              {' '}
              No nos escondemos en eso: te damos el retracto y cumplimos los deberes de información
              del artículo 50 por contrato, lo tengas por ley o no.
            </strong>{' '}
            Y no renunciamos a nada en tu nombre: las normas de esa ley son de orden público y
            cualquier estipulación en contrario se tiene por no escrita (artículo 4).
          </p>
        </Annex>
      </Section>

      <Section id="disponibilidad" n={8} title="Disponibilidad: lo que no podemos prometer">
        <p>
          AutoKufe depende de que los sistemas de la DIAN estén arriba y de que la consulta pública de
          documentos siga funcionando como hasta hoy. La DIAN cambia esos sistemas sin avisarnos, y
          cuando lo hace el servicio puede quedar interrumpido mientras nos adaptamos.
        </p>
        <ul>
          <li>No prometemos un porcentaje de disponibilidad ni un tiempo máximo de respuesta.</li>
          <li>
            Si un trabajo falla, te decimos qué pasó y qué hacer, y no te cobramos los documentos que
            no se pudieron entregar.
          </li>
          <li>
            Si el servicio queda interrumpido por un período largo por causas nuestras, te devolvemos
            la parte del plan que no pudiste usar.
          </li>
          <li>
            Si la interrupción viene de un cambio del lado de la DIAN, te avisamos qué pasó y qué
            estamos haciendo. Mientras dure, no cobramos renovaciones.
          </li>
        </ul>
        <p>
          Esto no es una fórmula para zafar de responsabilidad: es la descripción honesta de un
          servicio que se apoya en un sistema de un tercero que no controlamos.
        </p>
      </Section>

      <Section id="uso" n={9} title="Uso correcto">
        <p>Al usar AutoKufe te comprometés a:</p>
        <ul>
          <li>
            Subir solamente listados y documentos de clientes <strong>tuyos</strong>, respecto de los
            cuales tengas la autorización o el fundamento legal para tratar sus datos. Esto es lo que
            desarrolla la{' '}
            <Link href="/tratamiento-datos">cláusula de tratamiento de datos</Link>, y es la
            obligación más importante que asumís.
          </li>
          <li>No usar el servicio para nada ilegal ni para datos que no te corresponden.</li>
          <li>
            No intentar revender el servicio como propio, ni automatizarlo para terceros fuera de tu
            propia práctica, sin acordarlo con nosotros por escrito.
          </li>
          <li>No intentar romper, sobrecargar o acceder a partes del sistema que no son tuyas.</li>
        </ul>
      </Section>

      <Section id="responsabilidad" n={10} title="Hasta dónde respondemos">
        <p>
          Respondemos por lo que depende de nosotros: que el procesamiento haga lo que decimos que
          hace, que tus datos estén guardados con las medidas que describimos, y que la plataforma de
          pago y acceso sea segura.
        </p>
        <p>No respondemos por:</p>
        <ul>
          <li>
            La exactitud de lo que la DIAN tenga publicado. Si un documento está mal en el origen,
            sale igual de mal del otro lado.
          </li>
          <li>
            Las decisiones tributarias que tomes, las declaraciones que presentes, ni las sanciones
            que te impongan por ellas. Esa es la frontera de la sección 2: no damos asesoría.
          </li>
          <li>
            Interrupciones causadas por cambios o caídas de los sistemas de la DIAN, de tu proveedor
            de internet o de los proveedores de infraestructura que listamos en la{' '}
            <Link href="/tratamiento-datos#subencargados">cláusula de tratamiento de datos</Link>.
          </li>
          <li>Lucro cesante o daños indirectos.</li>
        </ul>
        <p>
          Cuando sí respondemos, nuestra responsabilidad total se limita a lo que hayas pagado por el
          servicio en los <strong>12 meses</strong> anteriores al hecho.
        </p>
        <Flag label="Lo que este límite nunca cubre">
          <p>
            Este límite no aplica al dolo ni a la culpa grave, ni a nada que la ley colombiana no
            permita limitar. Si una norma de orden público dice que respondemos más, respondemos más,
            y esta sección se lee sin efecto en esa parte.
          </p>
        </Flag>
        <Annex>
          <p>
            El artículo 4 de la Ley 1480 de 2011 declara sus disposiciones de orden público y tiene
            por no escrita cualquier estipulación en contrario; el artículo 34 ordena interpretar las
            condiciones generales de la manera más favorable al consumidor y resolver la duda a su
            favor. El literal f) del artículo 50 hace responsable al proveedor por las fallas en la
            seguridad de las transacciones realizadas por los medios que dispuso, propios o ajenos.
          </p>
        </Annex>
      </Section>

      <Section id="reclamos" n={11} title="Reclamos: a dónde escribir y qué pasa después">
        <p>
          Escribinos a <Todo>{PENDING.email}</Todo>. Toda petición, queja o reclamo recibe un número
          de radicado con fecha y hora, y podés hacerle seguimiento con ese número.
        </p>
        <p>
          Si lo tuyo es sobre tus datos personales (conocer, actualizar, rectificar, suprimir,
          revocar la autorización), el canal y los plazos están en la{' '}
          <Link href="/privacidad#derechos">política de privacidad</Link>: 10 días hábiles para una
          consulta y 15 días hábiles para un reclamo, con las prórrogas que la ley permite.
        </p>
        <p>
          Si no te resolvemos, podés acudir a la Superintendencia de Industria y Comercio, que es la
          autoridad de protección al consumidor y de protección de datos personales en Colombia:{' '}
          <a href="https://www.sic.gov.co" target="_blank" rel="noopener noreferrer">
            www.sic.gov.co
          </a>
          .
        </p>
        <Annex label="Sobre pagos electrónicos">
          <p>
            La ley colombiana prevé la reversión del pago en operaciones de comercio electrónico
            pagadas con tarjeta u otro instrumento de pago electrónico, cuando hay fraude, una
            operación no solicitada, un producto no recibido, o uno que no corresponde o es
            defectuoso. El procedimiento del artículo 51 de la Ley 1480 de 2011 exige presentar la
            queja ante el proveedor y notificar al emisor del instrumento de pago dentro de los 5 días
            hábiles siguientes a conocer el hecho. El artículo está redactado para
            &ldquo;ventas de bienes&rdquo;, y hasta dónde alcanza en una suscripción a un servicio es
            algo que no damos por resuelto; si querés usarlo, hacelo y nosotros colaboramos con el
            trámite ante el emisor en lugar de discutirte si aplica.
          </p>
        </Annex>
      </Section>

      <Section id="cambios" n={12} title="Cambios en estos términos y en el servicio">
        <ul>
          <li>
            Si cambiamos algo importante de estos términos, te avisamos por correo antes de que
            aplique, y la fecha de &ldquo;última revisión&rdquo; de arriba cambia.
          </li>
          <li>
            Si el cambio no te sirve, podés cancelar antes de que empiece a regir y no se te cobra la
            renovación.
          </li>
          <li>
            Podés consultar, imprimir y descargar esta página en cualquier momento, antes y después de
            suscribirte. Guardamos la versión que aceptaste.
          </li>
          <li>
            Si quitamos una función del servicio, lo avisamos con antelación y, si era parte de lo que
            pagaste, te devolvemos la parte correspondiente.
          </li>
        </ul>
      </Section>

      <Section id="ley" n={13} title="Ley aplicable">
        <p>
          Este contrato se rige por la ley colombiana. Para cualquier controversia son competentes los
          jueces colombianos y, en lo que le corresponda, la Superintendencia de Industria y Comercio.
          Nada de lo que diga este contrato te quita el derecho de acudir a ellos.
        </p>
      </Section>
    </LegalShell>
  )
}
