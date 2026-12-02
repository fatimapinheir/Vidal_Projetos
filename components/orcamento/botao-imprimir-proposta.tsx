"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Dispara a impressão do navegador, de onde sai o PDF.
 *
 * Mesma escolha do RDO: gerar PDF no servidor exigiria um navegador headless
 * só para isso, e a impressão nativa dá o mesmo resultado, respeita o CSS de
 * impressão e já vem com "Salvar como PDF" em qualquer sistema.
 */
export function BotaoImprimirProposta() {
  return (
    <div className="proposta-acoes">
      <Button type="button" onClick={() => window.print()}>
        <Printer className="size-4" />
        Baixar / imprimir
      </Button>
      <p className="text-xs text-muted-foreground">
        Na janela de impressão, escolha &ldquo;Salvar como PDF&rdquo;.
      </p>
    </div>
  );
}
