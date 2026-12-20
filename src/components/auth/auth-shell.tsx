import Link from "next/link";

const STEPS = [
  "Descarga el listado de tu cliente en el portal de la DIAN.",
  "Súbelo aquí. El cliente se crea solo.",
  "Recibe su Excel, mes por mes.",
];

export function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ak ak-auth">
      <aside className="ak-auth-band">
        <Link href="/" className="ak-brand">
          AutoKufe
        </Link>
        <div>
          <p className="ak-auth-head">
            Del listado de la DIAN a tu <em>Excel</em>.
          </p>
          <ol>
            {STEPS.map((text, i) => (
              <li key={text}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {text}
              </li>
            ))}
          </ol>
        </div>
        <p className="ak-auth-note">AutoKufe no es una entidad de la DIAN.</p>
      </aside>
      <main>
        <div className="ak-auth-form">
          <p className="ak-kick">Acceso</p>
          <h1 className="ak-h1">{title}</h1>
          <p className="ak-lead">{description}</p>
          <div className="ak-auth-body">{children}</div>
        </div>
      </main>
    </div>
  );
}
