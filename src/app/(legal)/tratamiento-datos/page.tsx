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
  title: 'Tratamiento de datos (habeas data) · AutoKufe',
  description:
    'La cláusula que aceptás sobre los datos de tus clientes: vos sos el responsable, AutoKufe es encargado. Qué guardamos, cuánto, con qué proveedores y cómo se borra.',
}

const TOC: TocItem[] = [
  { id: 'papeles', label: 'Quién es quién' },
  { id: 'objeto', label: 'Qué autorizás con esta cláusula' },
  { id: 'declaras', label: 'Lo que vos declarás' },
  { id: 'guardamos', label: 'Qué guardamos' },
  { id: 'finalidad', label: 'Para qué, y para qué no' },
  { id: 'seguridad', label: 'Cómo lo protegemos' },
  { id: 'depuracion', label: 'Depuración con datos falsos' },
  { id: 'borrado', label: 'Borrado y retención' },
  { id: 'subencargados', label: 'Proveedores y países' },
  { id: 'titulares', label: 'Si te escribe un titular' },
  { id: 'incidentes', label: 'Incidentes de seguridad' },
  { id: 'reserva', label: 'Reserva de información tributaria' },
  { id: 'vigencia', label: 'Vigencia y terminación' },
]

export default function TratamientoDatosPage() {
  if (!LEGAL_PAGES_VISIBLE) notFound()
  return (
    <LegalShell
      current="tratamiento-datos"
      kicker="Cláusula de tratamiento de datos · habeas data"
      title={
        <>
          Los datos de <em>tus clientes</em>
        </>
      }
      lede={
        <>
          Dentro del listado que subís viajan datos de terceros: nombres, NIT (que en una persona
          natural es su cédula) y montos. Esta cláusula es el acuerdo sobre esos datos. La aceptás al
          crear la cuenta, y es lo que en la ley colombiana se llama{' '}
          <em>contrato de transmisión de datos personales</em>.
        </>
      }
      toc={TOC}
    >
      <Section id="papeles" n={1} title="Quién es quién">
        <table>
          <thead>
            <tr>
              <th>Papel</th>
              <th>Quién</th>
              <th>Qué significa</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Titular</td>
              <td>Tu cliente y los terceros que aparecen en sus documentos</td>
              <td>La persona natural cuyos datos se tratan</td>
            </tr>
            <tr>
              <td>Responsable</td>
              <td>
                Vos
                <span className="where">
                  O tu cliente, si vos mismo actuás como encargado suyo
                </span>
              </td>
              <td>Quien decide sobre la base de datos y sobre el tratamiento</td>
            </tr>
            <tr>
              <td>Encargado</td>
              <td>AutoKufe</td>
              <td>Quien trata los datos por cuenta del responsable, bajo su instrucción</td>
            </tr>
          </tbody>
        </table>
        <p>
          AutoKufe no decide nada sobre estos datos: procesa el listado que vos subís, con el alcance
          que vos definís, para la finalidad que vos fijás. La relación con el contribuyente es tuya.
        </p>
        <Annex>
          <p>
            Artículo 3 de la Ley 1581 de 2012: titular (literal f), responsable (literal e), encargado
            (literal d). Los datos de personas jurídicas no son datos personales en el sentido de esta
            ley, porque el literal c) define el dato personal como aquel asociable a personas
            naturales; el NIT de una persona natural, en cambio, sí lo es, y por eso esta cláusula
            trata todo el contenido del listado como si fuera información protegida.
          </p>
        </Annex>
      </Section>

      <Section id="objeto" n={2} title="Qué autorizás con esta cláusula">
        <p>
          Nos instruís a descargar, almacenar, procesar y entregarte los documentos electrónicos de
          tus clientes, y a producir con ellos el Excel y los formatos de Exógena. Nada más.
        </p>
        <p>Como encargado, AutoKufe se compromete a:</p>
        <ol>
          <li>Tratar los datos conforme a los principios que los tutelan.</li>
          <li>Salvaguardar la seguridad de las bases de datos en que estén contenidos.</li>
          <li>Guardar confidencialidad respecto del tratamiento.</li>
          <li>
            Aplicar tu política de tratamiento de la información y tratar los datos solo con la
            finalidad que los titulares hayan autorizado.
          </li>
        </ol>
        <Annex label="Por qué esta cláusula es un contrato y no un aviso">
          <p>
            El artículo 2.2.2.25.5.2 del Decreto 1074 de 2015 exige que el contrato entre responsable
            y encargado señale los alcances del tratamiento, las actividades que el encargado realiza
            por cuenta del responsable y las obligaciones del encargado frente al titular y al
            responsable, y que incluya expresamente las tres obligaciones que acabás de leer en los
            numerales 1 a 3. El numeral 2 del artículo 2.2.2.25.5.1 dispone que, existiendo ese
            contrato, las transmisiones internacionales entre responsable y encargado no requieren
            informarse al titular ni contar con su consentimiento. Esa es la razón por la que esta
            página existe como cláusula aceptada y no como un simple aviso informativo.
          </p>
        </Annex>
      </Section>

      <Section id="declaras" n={3} title="Lo que vos declarás al aceptar">
        <Flag label="Tu obligación más importante">
          <p>
            Declarás que tenés la autorización del titular, o un fundamento legal que la releve, para
            tratar los datos que subís y para encargarnos ese tratamiento; y que si actuás como
            encargado de tu propio cliente, contás con su habilitación para subcontratarnos.
          </p>
          <p>
            Esto no es una formalidad para pasarte el problema: es lo único que nosotros, desde acá,
            no podemos verificar. No podemos saber si tu cliente te autorizó. Vos sí.
          </p>
        </Flag>
        <p>También declarás que:</p>
        <ul>
          <li>Los listados que subís corresponden a clientes tuyos y no a terceros ajenos.</li>
          <li>
            Informaste a tus clientes, o se lo informarás, que usás un proveedor externo para
            procesar sus documentos. Si querés, te damos un texto listo para incluir en tu propia
            política.
          </li>
          <li>
            Nos avisarás de cualquier novedad relevante sobre esos datos: una revocatoria de
            autorización, una rectificación, una solicitud de supresión.
          </li>
        </ul>
        <Annex>
          <p>
            El artículo 17 de la Ley 1581 de 2012 pone en cabeza del responsable solicitar y conservar
            copia de la autorización (literal b), informar la finalidad al titular (literal c) y
            suministrar al encargado <em>únicamente datos cuyo tratamiento esté previamente
            autorizado</em> (literal h), además de comunicar oportunamente las novedades (literal f) y
            las rectificaciones (literal g).
          </p>
          <p>
            Sobre la subcontratación cuando vos mismo sos encargado de tu cliente: la Ley 1581 y el
            Decreto 1074 regulan la cadena responsable &rarr; encargado, y no regulan expresamente un
            segundo nivel. No lo damos por resuelto; por eso te pedimos la declaración.
          </p>
        </Annex>
      </Section>

      <Section id="guardamos" n={4} title="Qué guardamos">
        <table>
          <thead>
            <tr>
              <th>Qué</th>
              <th>De dónde sale</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>El listado</td>
              <td>El archivo de Excel que subís</td>
            </tr>
            <tr>
              <td>Los documentos</td>
              <td>
                Descargados de la consulta pública de documentos electrónicos de la DIAN, uno por uno,
                usando el identificador que ya viene en tu listado
              </td>
            </tr>
            <tr>
              <td>El resultado</td>
              <td>El Excel y los formatos de Exógena que generamos</td>
            </tr>
            <tr>
              <td>Registros del trabajo</td>
              <td>
                Qué se procesó y qué falló
                <span className="where">Con identificadores, sin nombres, NIT ni montos</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          AutoKufe no usa credenciales de la DIAN, no firma nada, no presenta declaraciones y no te
          representa ante la administración. Consulta documentos públicos con el identificador que vos
          ya tenés. Como decimos en los{' '}
          <Link href="/terminos#que-hace">términos</Link>, no tenemos vínculo ni autorización de la
          DIAN.
        </p>
      </Section>

      <Section id="finalidad" n={5} title="Para qué los usamos, y para qué no">
        <p>Solo para ejecutar el trabajo que pediste. En concreto, AutoKufe no:</p>
        <ul>
          <li>Usa los datos de tus clientes para fines propios, de ninguna clase.</li>
          <li>Los vende, los cede, ni los comparte con nadie fuera de los proveedores de la sección 9.</li>
          <li>Los usa para entrenar modelos, ni para estadísticas, ni para producto.</li>
          <li>Los cruza entre clientes distintos ni entre cuentas distintas.</li>
        </ul>
        <p>
          Si en algún momento quisiéramos hacer algo distinto con ellos, haría falta una instrucción
          tuya por escrito, y la autorización del titular que la respalde.
        </p>
        <Annex>
          <p>
            Principio de finalidad, artículo 4 literal b) de la Ley 1581 de 2012: el tratamiento debe
            obedecer a una finalidad legítima informada al titular. Principio de acceso y circulación
            restringida, literal f): el tratamiento solo puede hacerlo quien el titular autorice o las
            personas previstas en la ley. Deber del encargado de permitir el acceso a la información
            únicamente a quienes pueden tenerlo: artículo 18 literal j).
          </p>
        </Annex>
      </Section>

      <Section id="seguridad" n={6} title="Cómo lo protegemos">
        <ul>
          <li>
            <strong>Cifrado en reposo, archivo por archivo.</strong> Cada archivo se cifra con su
            propia clave, y esa clave se guarda cifrada con una clave maestra que no vive en el mismo
            lugar que los archivos.
          </li>
          <li>
            <strong>Borrar es destruir la clave.</strong> Al eliminar, se destruye la clave del
            archivo. Sin la clave el contenido no se recupera, tampoco por nosotros.
          </li>
          <li>
            <strong>Acceso limitado.</strong> A los datos de un trabajo accede el proceso que lo
            ejecuta y la persona que opera el servicio cuando hace falta resolver una falla.
          </li>
          <li>
            <strong>Ambientes separados.</strong> Pruebas y producción usan claves maestras distintas.
          </li>
          <li>
            <strong>Confidencialidad permanente.</strong> La obligación de reserva sigue después de
            que termine la relación contigo.
          </li>
        </ul>
        <p>
          Estas son nuestras medidas, no una lista de requisitos legales: la ley fija el deber de
          adoptar medidas técnicas, humanas y administrativas adecuadas y deja a la Superintendencia
          impartir instrucciones.
        </p>
        <Annex>
          <p>
            Artículo 4 literales g) y h) de la Ley 1581 de 2012; artículo 18 literal b), que impone al
            encargado conservar la información bajo condiciones de seguridad que impidan su
            adulteración, pérdida, consulta, uso o acceso no autorizado o fraudulento; artículo
            2.2.2.25.3.7 del Decreto 1074 de 2015.
          </p>
        </Annex>
      </Section>

      <Section id="depuracion" n={7} title="Cuando algo falla, no miramos datos reales">
        <p>
          Para reproducir un error necesitamos un caso igual al que falló. En lugar de abrir tus
          documentos, generamos una <strong>copia pseudonimizada</strong>: la estructura del documento
          se conserva y los nombres, NIT y montos se reemplazan por valores falsos. Sobre esa copia se
          hace la depuración.
        </p>
        <p>
          Los registros de producción llevan identificadores de trabajos y documentos, no nombres, NIT
          ni montos, para que investigar una falla no exija leer información de nadie.
        </p>
      </Section>

      <Section id="borrado" n={8} title="Borrado y retención">
        <ul>
          <li>
            <strong>Vos podés pedir el borrado cuando quieras</strong>, por documento, por cliente o
            de toda la cuenta. El mecanismo es gratuito y está dentro de la aplicación; si no lo
            encontrás, escribinos.
          </li>
          <li>
            Cuando un titular pide la supresión, se tramita como reclamo:{' '}
            <strong>15 días hábiles</strong>, prorrogables por 8 más avisándote el motivo.
          </li>
          <li>
            Cumplida la finalidad del trabajo, suprimimos los datos. No fijamos un número de meses
            porque la norma no lo fija: ata el tiempo a la finalidad y a los deberes contables,
            fiscales y jurídicos aplicables.
          </li>
          <li>
            La supresión no procede sobre lo que un deber legal o contractual nos obligue a conservar.
            Si ese es el caso, te decimos qué quedó y por qué.
          </li>
          <li>
            Al cerrar tu cuenta, los datos de tus clientes se eliminan con la misma regla, salvo esa
            excepción.
          </li>
        </ul>
        <Annex>
          <p>
            Artículo 2.2.2.25.2.8 del Decreto 1074 de 2015 (conservación limitada a lo razonable y
            necesario según la finalidad, atendiendo los aspectos administrativos, contables, fiscales,
            jurídicos e históricos; supresión cumplida la finalidad; deber de documentar los
            procedimientos). Artículo 2.2.2.25.2.6 (mecanismos gratuitos y de fácil acceso para pedir
            supresión o revocar la autorización; improcedencia cuando hay deber legal o contractual de
            permanecer). Artículo 15 de la Ley 1581 de 2012 (plazos del reclamo). Artículo 18 literal
            c) (el encargado realiza oportunamente la actualización, rectificación o supresión).
          </p>
        </Annex>
      </Section>

      <Section id="subencargados" n={9} title="Proveedores, y en qué país están">
        <p>
          Para prestar el servicio usamos los proveedores de abajo. Los datos de tus clientes salen de
          Colombia, y eso te lo decimos de frente con nombre y país.
        </p>
        <table>
          <thead>
            <tr>
              <th>Proveedor</th>
              <th>Qué ve</th>
              <th>Dónde</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Supabase</td>
              <td>Metadatos de trabajos y documentos</td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Backblaze B2</td>
              <td>
                Los archivos, cifrados
                <span className="where">Guarda bytes cifrados; no tiene las claves</span>
              </td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Fly.io</td>
              <td>
                El procesamiento en memoria
                <span className="where">Es donde el documento se descifra para procesarlo</span>
              </td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Vercel</td>
              <td>
                La aplicación web
                <span className="where">Lo que ves en pantalla; no almacena los documentos</span>
              </td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>Rayobyte</td>
              <td>
                La red por la que se consulta la DIAN
                <span className="where">Transporta la consulta; no almacena documentos</span>
              </td>
              <td>Estados Unidos</td>
            </tr>
            <tr>
              <td>CapSolver</td>
              <td>
                La verificación de la página de la DIAN
                <span className="where">No recibe los documentos descargados</span>
              </td>
              <td>
                En revisión
                <span className="where">
                  No tenemos establecida su jurisdicción. Preferimos decirlo.
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          Todos actúan por nuestra cuenta y bajo nuestras instrucciones. En la ley colombiana eso es
          una <em>transmisión</em>, y se hace al amparo de un contrato con cada proveedor. La lista de
          países con nivel adecuado de protección la mantiene la Superintendencia de Industria y
          Comercio y puede cambiar; si cambia de forma que nos afecte, lo ajustamos y actualizamos
          esta página.
        </p>
        <p>Si agregamos, cambiamos o quitamos un proveedor, lo actualizamos acá y te avisamos.</p>
        <Annex>
          <p>
            Artículo 26 de la Ley 1581 de 2012. Artículo 2.2.2.25.1.3 del Decreto 1074 de 2015
            (numerales 4 y 5: transferencia frente a transmisión). Artículo 2.2.2.25.5.1 numeral 2 y
            artículo 2.2.2.25.5.2. Circular Única de la SIC, Título V, Capítulo Tercero, numeral 3.2,
            versión publicada del 29 de septiembre de 2022, que incluye a Estados Unidos de América; su
            parágrafo tercero aclara que el simple tránsito transfronterizo de datos no constituye
            transferencia, y su parágrafo cuarto permite la transmisión a los países con nivel adecuado
            en los términos que rigen la transferencia.
          </p>
        </Annex>
      </Section>

      <Section id="titulares" n={10} title="Si te escribe un titular, o si nos escribe a nosotros">
        <ul>
          <li>
            El titular puede ejercer sus derechos ante vos, que sos el responsable, o ante nosotros
            como encargados. La ley lo permite en los dos sentidos.
          </li>
          <li>
            Si nos escribe directamente a <Todo>{PENDING.privacyEmail}</Todo>, lo atendemos y te
            avisamos. Cuando no somos los competentes para resolverlo, lo trasladamos a quien
            corresponda en <strong>2 días hábiles</strong> y se lo informamos al interesado.
          </li>
          <li>
            Si te escribe a vos y necesitás algo de nosotros — una copia, una rectificación, un
            borrado —, lo hacemos dentro de los plazos de la sección 8, y actualizamos lo que nos
            reportes dentro de los <strong>5 días hábiles</strong> siguientes a recibirlo.
          </li>
          <li>
            Mientras un reclamo esté en trámite lo marcamos como tal, y si una autoridad nos notifica
            un proceso judicial sobre la calidad de un dato, insertamos la leyenda correspondiente.
          </li>
        </ul>
        <Annex>
          <p>
            Artículos 14 y 15 de la Ley 1581 de 2012, que facultan al titular a dirigirse al
            responsable <em>o</em> al encargado, con los plazos de 10 y 15 días hábiles y sus
            prórrogas de 5 y 8. Artículo 15 numeral 1, traslado al competente en 2 días hábiles.
            Artículo 18: literal d) (actualizar lo reportado por el responsable dentro de los 5 días
            hábiles), literal e) (tramitar consultas y reclamos), literales g) y h) (leyendas
            &ldquo;reclamo en trámite&rdquo; e &ldquo;información en discusión judicial&rdquo;),
            literal i) (abstenerse de circular información controvertida cuyo bloqueo haya ordenado la
            Superintendencia).
          </p>
        </Annex>
      </Section>

      <Section id="incidentes" n={11} title="Incidentes de seguridad">
        <Flag label="Nuestro compromiso con un plazo">
          <p>
            Si hay una violación de nuestros códigos de seguridad, o una pérdida, robo o acceso no
            autorizado a datos de tus clientes, lo reportamos a la Superintendencia de Industria y
            Comercio <strong>dentro de los 15 días hábiles</strong> siguientes a detectarlo, y te
            avisamos a vos sin demora injustificada para que puedas cumplir con lo que te corresponda
            frente a tus clientes.
          </p>
          <p>
            Te contamos qué pasó, qué datos pudieron verse afectados y qué estamos haciendo, aunque
            todavía no tengamos el cuadro completo.
          </p>
        </Flag>
        <Annex>
          <p>
            La Circular Única de la Superintendencia de Industria y Comercio, Título V, aparte de
            reporte de novedades, impone el reporte de incidentes dentro de los quince (15) días
            hábiles siguientes a su detección a los responsables no obligados al RNBD{' '}
            <strong>y a los encargados del tratamiento</strong>, por el aplicativo de la Delegatura
            para la Protección de Datos Personales o cualquier canal habilitado. Deber legal de
            informar a la autoridad: artículo 18 literal k) de la Ley 1581 de 2012. El plazo para
            avisarte a vos es un compromiso contractual nuestro: no encontramos norma que lo fije.
          </p>
        </Annex>
      </Section>

      <Section id="reserva" n={12} title="Reserva de la información tributaria: qué nos obliga de verdad">
        <p>
          La reserva del Estatuto Tributario está dirigida a los funcionarios de la DIAN, a los bancos
          autorizados para recaudar y recibir declaraciones, y a las entidades privadas que la propia
          DIAN contrata. AutoKufe no es ninguna de esas, y no te vamos a decir que nos obliga una norma
          que no nos obliga.
        </p>
        <p>
          Lo que sí nos obliga, y es suficiente: el principio de confidencialidad de la ley de datos
          personales, los deberes del encargado, y este contrato. La reserva nos ata después de que
          termine la relación contigo.
        </p>
        <Annex>
          <p>
            El artículo 583 del Estatuto Tributario declara reservada la información tributaria sobre
            bases gravables y determinación privada de los impuestos <em>que figure en las
            declaraciones tributarias</em>, y limita su uso por los funcionarios de la administración;
            su inciso tercero extiende la reserva a los bancos y entidades autorizadas para recaudar y
            recibir declaraciones. El artículo 586 obliga a las entidades privadas contratadas
            <em> para</em> la administración tributaria. Lo que ata a AutoKufe es el artículo 4 literal
            h) de la Ley 1581 de 2012, que obliga a la reserva a todas las personas que intervengan en
            el tratamiento, incluso después de terminada su relación con esas labores, junto con los
            deberes del artículo 18.
          </p>
        </Annex>
      </Section>

      <Section id="vigencia" n={13} title="Vigencia y terminación">
        <ul>
          <li>
            Esta cláusula rige desde el <strong>{LAST_REVIEW}</strong> y se mantiene mientras tengas
            cuenta activa.
          </li>
          <li>
            Al terminar, AutoKufe suprime los datos de tus clientes con la regla de la sección 8. Si
            preferís recibir una copia antes del borrado, pedila y te la entregamos.
          </li>
          <li>
            Las obligaciones de confidencialidad y de reporte de incidentes sobreviven a la
            terminación.
          </li>
          <li>
            Si cambiamos algo sustancial de esta cláusula, te lo comunicamos antes de aplicarlo. Si el
            cambio toca la finalidad del tratamiento, hace falta una instrucción nueva tuya.
          </li>
        </ul>
      </Section>
    </LegalShell>
  )
}
