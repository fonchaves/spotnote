import { Spotnote } from '@fonchaves/spotnote';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <Spotnote build={process.env.NEXT_PUBLIC_APP_BUILD} />
      </body>
    </html>
  );
}
