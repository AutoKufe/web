import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { LEGAL_PAGES_VISIBLE } from '@/lib/legal'
import {
  Annex,
  Flag,
  LAST_REVIEW,
  LegalShell,
  PENDING,
  Section,
  Todo,
  type TocItem,
} from '../_components/LegalShell'

export const metadata: Metadata = {
  title: 'Política de privacidad · AutoKufe',
  description:
    'Qué datos tuyos guardamos, para qué, cuánto tiempo, dónde están, qué derechos tenés y en cuánto te respondemos.',
}

const TOC: TocItem[] = [
  { id: 'alcance', label: 'De qué trata' },
  { id: 'responsable', label: 'Quién responde' },
  { id: 'datos', label: 'Qué datos y para qué' },
  { id: 'derechos', label: 'Tus derechos' },
  { id: 'canal', label: 'Cómo ejercerlos' },
  { id: 'autorizacion', label: 'La autorización' },
  { id: 'sensibles', label: 'Datos sensibles' },
  { id: 'tiempo', label: 'Cuánto los guardamos' },
  { id: 'seguridad', label: 'Seguridad' },
  { id: 'incidentes', label: 'Si hay un incidente' },
  { id: 'donde', label: 'Dónde está la información' },
  { id: 'rnbd', label: 'Registro de bases de datos' },
  { id: 'vigencia', label: 'Vigencia y cambios' },
]

export default function PrivacidadPage() {
  if (!LEGAL_PAGES_VISIBLE) notFound()
  return (
    <LegalShell
      current="privacidad"
      kicker="Aviso de privacidad y política de tratamiento"
      title={
        <>
          Tus datos, <em>los tuyos</em>
        </>
      }
      lede={
        <>
          Esta página es sobre los datos del contador que usa AutoKufe: tu nombre, tu correo, tu
          cuenta, tu pago. Los datos de <strong>tus clientes</strong> que viajan dentro de los
          listados se rigen por otra cosa, la{' '}
          <Link href="/tratamiento-datos">cláusula de tratamiento de datos</Link>, porque ahí el
          responsable sos vos y nosotros somos encargados.
        </>
      }
      toc={TOC}
    >
      <Section id="alcance" n={1} title="De qué trata esta página, y de qué no">
        <table>
          <thead>
            <tr>
              <th>Datos de</th>
              <th>Quién decide sobre ellos</th>
              <th>Dónde se regula</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Vos (el contador)</td>
              <td>AutoKufe, como responsable</td>
              <td>Esta página</td>
            </tr>
            <tr>
              <td>Tus clientes</td>
              <td>
                Vos, como responsable o encargado
                <span className="where">AutoKufe actúa solo por tu cuenta y bajo tu instrucción</span>
              </td>
              <td>
                <Link href="/tratamiento-datos">Tratamiento de datos</Link>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          La separación no es un detalle formal: cambia quién le debe respuesta al titular y quién
          tiene que pedir autorización. Si te escribe un cliente tuyo preguntando por sus datos, la
          página que aplica es la otra.
        </p>
        <Annex>
          <p>
            El artículo 3 de la Ley 1581 de 2012 define responsable como quien decide sobre la base
            de datos o el tratamiento (literal e), y encargado como quien trata los datos por cuenta
            del responsable (literal d). El parágrafo del artículo 18 prevé expresamente que una
            misma persona reúna las dos calidades, y entonces le exige cumplir los deberes de cada
            una. Eso es exactamente la situación de AutoKufe.
          </p>
        </Annex>
      </Section>

      <Section id="responsable" n={2} title="Quién responde por tus datos">
        <table>
          <tbody>
            <tr>
              <td>Responsable</td>
              <td>
                <Todo>{PENDING.legalName}</Todo>, persona natural domiciliada en Colombia
              </td>
            </tr>
            <tr>
              <td>Domicilio</td>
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
            <tr>
              <td>Habeas data</td>
              <td>
                <Todo>{PENDING.privacyEmail}</Todo>
                <span className="where">
                  Canal para conocer, actualizar, rectificar y suprimir datos, y para revocar la
                  autorización. Atendido por la misma persona que opera AutoKufe.
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <Annex>
          <p>
            El artículo 2.2.2.25.3.1 del Decreto 1074 de 2015 exige que la política indique el nombre,
            domicilio, dirección, correo electrónico y teléfono del responsable, y la persona o área
            responsable de atender peticiones, consultas y reclamos. El artículo 2.2.2.25.4.4 obliga
            a todo responsable y encargado a designar a una persona o área que asuma la función de
            protección de datos personales.
          </p>
        </Annex>
      </Section>

      <Section id="datos" n={3} title="Qué datos recogemos y para qué">
        <table>
          <thead>
            <tr>
              <th>Dato</th>
              <th>Para qué</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Nombre</td>
              <td>Identificarte en tu cuenta y en las comunicaciones</td>
            </tr>
            <tr>
              <td>Correo</td>
              <td>
                Entrar a la cuenta, enviarte el código de la prueba, avisarte de trabajos, cobros y
                cambios en estos textos
              </td>
            </tr>
            <tr>
              <td>NIT o cédula</td>
              <td>Facturarte y, cuando corresponda, identificar tu entidad ante la consulta DIAN</td>
            </tr>
            <tr>
              <td>Teléfono</td>
              <td>Soporte, si lo diste</td>
            </tr>
            <tr>
              <td>Datos de tu plan</td>
              <td>Saber qué contrataste, qué consumiste y qué cobrar</td>
            </tr>
            <tr>
              <td>Registros técnicos</td>
              <td>
                Operar el servicio, investigar fallas y detectar abuso
                <span className="where">
                  Nuestros registros de producción llevan identificadores de trabajos y documentos,
                  no nombres, NIT ni montos.
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          No recogemos más de lo que hace falta para eso, y no vendemos ni cedemos tus datos a nadie
          para publicidad. Si algún día quisiéramos usarlos para una finalidad distinta, te
          pediríamos una autorización nueva.
        </p>
        <Annex>
          <p>
            El artículo 2.2.2.25.2.1 del Decreto 1074 de 2015 limita la recolección a los datos
            pertinentes y adecuados para la finalidad, y el artículo 2.2.2.25.2.2 exige una
            autorización nueva cuando el cambio de política se refiere a la finalidad del tratamiento.
            El pago lo procesa la pasarela que elijamos, que recibe los datos de tu medio de pago
            directamente: AutoKufe no almacena números de tarjeta.
          </p>
        </Annex>
      </Section>

      <Section id="derechos" n={4} title="Tus derechos">
        <ol>
          <li>Conocer, actualizar y rectificar tus datos personales.</li>
          <li>Pedirnos prueba de la autorización que nos diste.</li>
          <li>Que te informemos, si lo pedís, qué uso le dimos a tus datos.</li>
          <li>Presentar quejas ante la Superintendencia de Industria y Comercio.</li>
          <li>
            Revocar la autorización y pedir la supresión del dato, cuando en el tratamiento no se
            respeten los principios, derechos y garantías legales y constitucionales.
          </li>
          <li>Acceder gratis a tus datos personales que hayan sido objeto de tratamiento.</li>
        </ol>
        <p>
          El acceso gratuito está disponible <strong>al menos una vez por mes calendario</strong>, y
          además cada vez que cambiemos sustancialmente esta política.
        </p>
        <Annex>
          <p>
            Los seis derechos son los literales a) a f) del artículo 8 de la Ley 1581 de 2012. La
            gratuidad mensual está en el artículo 2.2.2.25.4.2 del Decreto 1074 de 2015, que también
            permite cobrar únicamente gastos de envío, reproducción y certificación cuando la
            periodicidad es mayor a una consulta por mes.
          </p>
        </Annex>
      </Section>

      <Section id="canal" n={5} title="Cómo ejercerlos y en cuánto te respondemos">
        <p>
          Escribí a <Todo>{PENDING.privacyEmail}</Todo> con tu identificación y qué necesitás. No hay
          formulario obligatorio ni costo. Te damos un radicado con fecha y hora.
        </p>
        <table>
          <thead>
            <tr>
              <th>Si pedís</th>
              <th>Plazo</th>
              <th>Prórroga</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Una consulta</td>
              <td>10 días hábiles</td>
              <td>
                5 días hábiles más
                <span className="where">Te avisamos el motivo y la fecha en que responderemos</span>
              </td>
            </tr>
            <tr>
              <td>Un reclamo</td>
              <td>15 días hábiles</td>
              <td>
                8 días hábiles más
                <span className="where">Mismo aviso previo</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          Si el reclamo llega incompleto, te lo pedimos completar dentro de los 5 días siguientes.
          Mientras el reclamo esté en trámite, lo marcamos como tal en nuestros registros dentro de
          los 2 días hábiles siguientes. Si no somos nosotros los competentes, trasladamos el caso a
          quien corresponda en 2 días hábiles y te lo informamos.
        </p>
        <p>
          Antes de ir a la Superintendencia tenés que haber pasado por nuestro canal: la ley lo pide
          como requisito, y nos parece justo que tengamos la primera oportunidad de arreglarlo.
        </p>
        <Annex>
          <p>
            Plazos y reglas de los artículos 14 y 15 de la Ley 1581 de 2012. El requisito de
            procedibilidad ante la SIC está en el artículo 16. El artículo 2.2.2.25.2.6 del Decreto
            1074 de 2015 exige que los mecanismos para pedir supresión o revocar la autorización sean
            gratuitos y de fácil acceso, y aclara que no proceden cuando el titular tiene un deber
            legal o contractual de permanecer en la base de datos.
          </p>
        </Annex>
      </Section>

      <Section id="autorizacion" n={6} title="La autorización que nos das">
        <p>
          Cuando creás la cuenta marcás una casilla que dice que aceptás esta política. Esa casilla
          nunca viene marcada: la marcás vos. Guardamos qué versión aceptaste, con fecha y hora, y te
          damos copia si la pedís.
        </p>
        <p>
          Podés revocarla en cualquier momento por el canal de arriba. Si la revocás, eliminamos tus
          datos salvo en lo que tengamos un deber legal o contractual de conservarlos; en ese caso te
          decimos exactamente qué quedó y por qué.
        </p>
        <Annex>
          <p>
            El artículo 9 de la Ley 1581 de 2012 exige autorización previa e informada, obtenida por
            un medio que pueda consultarse después. El artículo 2.2.2.25.2.4 del Decreto 1074 de 2015
            acepta la autorización por escrito, oral o mediante conductas inequívocas, y dice que
            <em> en ningún caso el silencio podrá asimilarse a una conducta inequívoca</em>. El
            artículo 2.2.2.25.2.5 obliga a conservar la prueba.
          </p>
        </Annex>
      </Section>

      <Section id="sensibles" n={7} title="Datos sensibles: no te los pedimos">
        <p>
          AutoKufe no pide ni trata datos sensibles. No preguntamos por salud, vida sexual, origen
          racial o étnico, orientación política, convicciones religiosas o filosóficas, pertenencia a
          sindicatos u organizaciones, ni datos biométricos. Tampoco condicionamos ninguna función a
          que entregues alguno.
        </p>
        <Annex>
          <p>
            La lista es la del artículo 5 de la Ley 1581 de 2012. El artículo 6 prohíbe su tratamiento
            salvo en los casos que enumera, y el artículo 2.2.2.25.2.3 del Decreto 1074 de 2015
            agrega que ninguna actividad puede condicionarse a que el titular suministre datos
            sensibles.
          </p>
        </Annex>
      </Section>

      <Section id="tiempo" n={8} title="Cuánto tiempo los guardamos">
        <ul>
          <li>
            Mientras tengas la cuenta abierta, y después mientras un deber legal o contractual nos
            obligue a conservarlos (por ejemplo, los soportes de facturación).
          </li>
          <li>Cumplida la finalidad y vencido ese deber, los suprimimos.</li>
          <li>Si pedís la supresión antes, aplicamos el plazo del reclamo de la sección 5.</li>
        </ul>
        <p>
          No te prometemos un número fijo de meses, porque la norma no fija uno: ata el tiempo a la
          finalidad y a los deberes contables, fiscales y jurídicos aplicables. Preferimos decirlo así
          que inventar una cifra que suene bien.
        </p>
        <Annex>
          <p>
            El artículo 2.2.2.25.2.8 del Decreto 1074 de 2015 permite conservar los datos solo durante
            el tiempo razonable y necesario según las finalidades, atendiendo los aspectos
            administrativos, contables, fiscales, jurídicos e históricos de la información, y ordena
            suprimirlos una vez cumplida la finalidad, salvo obligación legal o contractual de
            conservarlos. El mismo artículo exige documentar los procedimientos de conservación y
            supresión, y lo hacemos.
          </p>
        </Annex>
      </Section>

      <Section id="seguridad" n={9} title="Seguridad">
        <p>Lo que hacemos hoy, concretamente:</p>
        <ul>
          <li>
            Los archivos se guardan <strong>cifrados</strong>. Cada archivo tiene su propia clave, y
            esa clave está cifrada con una clave maestra que no vive junto a los archivos. Borrar un
            archivo significa destruir su clave: sin ella el contenido no se puede recuperar, ni por
            nosotros.
          </li>
          <li>
            Cuando necesitamos reproducir un error, trabajamos con <strong>copias
            pseudonimizadas</strong> — nombres, NIT y montos reemplazados — nunca con datos reales.
          </li>
          <li>
            Los registros de producción llevan identificadores de trabajos y documentos, no nombres,
            NIT ni montos.
          </li>
          <li>
            Al servicio accede únicamente quien debe acceder, y cada ambiente (pruebas y producción)
            tiene claves distintas.
          </li>
          <li>La confidencialidad nos obliga también después de que termine la relación.</li>
        </ul>
        <p>
          Estas son <strong>nuestras</strong> medidas, descritas para que sepas qué esperar. No las
          presentamos como &ldquo;las que la ley exige&rdquo;: la norma fija el deber de adoptar
          medidas técnicas, humanas y administrativas adecuadas, y deja a la autoridad impartir
          instrucciones sobre ellas.
        </p>
        <Annex>
          <p>
            Principio de seguridad: artículo 4 literal g) de la Ley 1581 de 2012. Principio de
            confidencialidad, que subsiste tras terminar la relación: literal h) del mismo artículo.
            Deber de conservar la información bajo condiciones de seguridad: artículos 17 literal d)
            y 18 literal b). El artículo 2.2.2.25.3.7 del Decreto 1074 de 2015 encarga a la
            Superintendencia impartir las instrucciones sobre medidas de seguridad.
          </p>
        </Annex>
      </Section>

      <Section id="incidentes" n={10} title="Si hay un incidente de seguridad">
        <Flag label="Nuestro compromiso con un plazo">
          <p>
            Si hay una violación de nuestros códigos de seguridad, o una pérdida, robo o acceso no
            autorizado a información personal, lo reportamos a la Superintendencia de Industria y
            Comercio <strong>dentro de los 15 días hábiles</strong> siguientes a detectarlo, y te
            avisamos a vos sin demora injustificada, con lo que sepamos y lo que estemos haciendo.
          </p>
          <p>
            No esperamos a estar seguros de que hubo daño para contarlo. Si lo que pasó todavía no
            está claro, te lo decimos así.
          </p>
        </Flag>
        <Annex>
          <p>
            La Circular Única de la Superintendencia de Industria y Comercio, Título V, en el aparte
            de reporte de novedades, dispone que los responsables no obligados a registrar sus bases
            de datos en el RNBD <strong>y los encargados del tratamiento</strong> deben reportar los
            incidentes de seguridad por el aplicativo de la Delegatura para la Protección de Datos
            Personales, o por cualquier canal habilitado, dentro de los quince (15) días hábiles
            siguientes al momento en que se detecten y sean puestos en conocimiento del área encargada
            de atenderlos. Define el incidente como la violación de los códigos de seguridad o la
            pérdida, robo o acceso no autorizado de información de una base de datos. El deber legal
            de informar a la autoridad está en el artículo 18 literal k) de la Ley 1581 de 2012. El
            plazo para avisarte a vos no lo fija ninguna norma que hayamos encontrado: es un
            compromiso contractual nuestro.
          </p>
        </Annex>
      </Section>

      <Section id="donde" n={11} title="Dónde está la información (sí, sale de Colombia)">
        <p>
          AutoKufe corre sobre servicios de terceros, y esos servicios están fuera de Colombia. Te
          decimos cuáles son, qué hacen y dónde están.
        </p>
        <table>
          <thead>
            <tr>
              <th>Proveedor</th>
              <th>Qué hace</th>
              <th>Dónde</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Supabase</td>
              <td>Base de datos de la cuenta y los trabajos</td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Backblaze B2</td>
              <td>Almacenamiento de archivos, cifrados</td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Fly.io</td>
              <td>Servidores donde corre el procesamiento</td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Vercel</td>
              <td>Alojamiento de esta página web y de la aplicación</td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Rayobyte</td>
              <td>Red por la que se hacen las consultas a la DIAN</td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>CapSolver</td>
              <td>Resuelve la verificación de la página de consulta de la DIAN</td>
              <td>
                En revisión
                <span className="where">
                  No tenemos establecida su jurisdicción. Lo decimos en lugar de suponerla.
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          Estos proveedores actúan <strong>por nuestra cuenta y bajo nuestras instrucciones</strong>:
          no deciden nada sobre tus datos ni los usan para sus propios fines. Eso, en la ley
          colombiana, es una <em>transmisión</em>, no una transferencia, y se hace al amparo de un
          contrato con cada proveedor.
        </p>
        <p>
          La lista de países con nivel adecuado de protección la mantiene la Superintendencia de
          Industria y Comercio y puede cambiar. Si cambia de forma que nos afecte, lo ajustamos y
          actualizamos esta página.
        </p>
        <Annex>
          <p>
            El artículo 26 de la Ley 1581 de 2012 prohíbe la transferencia de datos a países sin
            nivel adecuado de protección, con las excepciones que enumera. El artículo 2.2.2.25.1.3
            del Decreto 1074 de 2015 distingue transferencia (el receptor es a su vez responsable) de
            transmisión (el encargado trata por cuenta del responsable). El numeral 2 del artículo
            2.2.2.25.5.1 establece que las transmisiones internacionales entre responsable y encargado
            no requieren informarse al titular ni contar con su consentimiento cuando existe un
            contrato en los términos del artículo 2.2.2.25.5.2, que fija su contenido mínimo. La
            Circular Única de la SIC, Título V, Capítulo Tercero, numeral 3.2, en la versión publicada
            del 29 de septiembre de 2022, incluye a Estados Unidos de América entre los países con
            nivel adecuado de protección, y su parágrafo cuarto permite la transmisión a esos países
            en los términos que rigen la transferencia.
          </p>
        </Annex>
      </Section>

      <Section id="rnbd" n={12} title="Registro Nacional de Bases de Datos">
        <p>
          AutoKufe <strong>no está obligado</strong> a inscribir bases de datos en el Registro
          Nacional de Bases de Datos de la Superintendencia, por dos razones independientes: quien lo
          opera es una persona natural, y respecto de los datos de tus clientes AutoKufe es encargado,
          no responsable.
        </p>
        <p>
          Eso no nos exime de <strong>ningún</strong> otro deber de la Ley 1581 de 2012, y el propio
          decreto que nos excluye lo dice con esas palabras. Decimos esto porque &ldquo;no estamos
          obligados a registrar&rdquo; se lee a veces como &ldquo;no nos aplica la ley&rdquo;, y no es
          así.
        </p>
        <Annex>
          <p>
            El artículo 1 del Decreto 090 de 2018 (18 de enero de 2018) reemplazó el artículo
            2.2.2.26.1.2 del Decreto 1074 de 2015, y dejó como obligados a inscribir únicamente a
            (a) las sociedades y entidades sin ánimo de lucro con activos totales superiores a 100.000
            UVT y (b) las personas jurídicas de naturaleza pública. Sus considerandos dicen:
            &ldquo;Igualmente, serán excluidas las personas naturales&rdquo;, y también que la
            limitación &ldquo;no implica de ninguna manera que las personas jurídicas y naturales que
            se exceptúan de efectuar dicho registro queden relevadas del cumplimiento de los demás
            deberes establecidos para los Responsables del Tratamiento&rdquo;.
          </p>
        </Annex>
      </Section>

      <Section id="vigencia" n={13} title="Vigencia y cambios">
        <ul>
          <li>
            Esta política rige desde el <strong>{LAST_REVIEW}</strong>, y es la fecha de última
            revisión que aparece arriba.
          </li>
          <li>
            Las bases de datos de cuentas se mantienen mientras AutoKufe preste el servicio, con la
            regla de conservación de la sección 8.
          </li>
          <li>
            Si cambiamos algo sustancial — quién es el responsable, o para qué usamos los datos — te
            lo comunicamos antes de aplicarlo, y si el cambio es de finalidad te pedimos una
            autorización nueva.
          </li>
        </ul>
        <Annex>
          <p>
            Contenido mínimo exigido por el artículo 2.2.2.25.3.1 numeral 6 del Decreto 1074 de 2015
            (fecha de entrada en vigencia de la política y período de vigencia de la base de datos) y
            regla de cambios sustanciales del artículo 2.2.2.25.2.2.
          </p>
        </Annex>
      </Section>
    </LegalShell>
  )
}
