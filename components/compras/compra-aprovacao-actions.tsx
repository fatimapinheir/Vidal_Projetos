"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  aprovarCompraAction,
  recusarCompraAction,
  pagarCompraAgoraAction,
} from "@/app/actions/compras";
import { enviarArquivoParaStorage, removerArquivosDoStorage } from "@/lib/storage/upload-direto";

export function CompraAprovacaoActions({
  obraId,
  compraId,
  parcelaUnicaId,
  podeSemComprovante = false,
}: {
  obraId: string;
  compraId: string;
  parcelaUnicaId?: string;
  /**
   * Dispensa o anexo (permissão `pagamento.sem_comprovante`, 0083). Padrão
   * `false`: esquecer a prop exige o comprovante, que é o lado seguro. A RPC
   * `aprovar_e_pagar_parcela` refaz a checagem no banco (0084).
   */
  podeSemComprovante?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [recusarOpen, setRecusarOpen] = useState(false);
  const [pagarOpen, setPagarOpen] = useState(false);

  function handleAprovar() {
    startTransition(async () => {
      try {
        const r = await aprovarCompraAction(compraId);
        if (r?.error) { toast.error(r.error); return; }
        toast.success("Ordem de compra aprovada.");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao aprovar.");
      }
    });
  }

  function handleRecusar(formData: FormData) {
    startTransition(async () => {
      try {
        const r = await recusarCompraAction(compraId, formData);
        if (r?.error) { toast.error(r.error); return; }
        toast.success("Ordem de compra recusada.");
        setRecusarOpen(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao recusar.");
      }
    });
  }

  function handlePagarAgora(formData: FormData) {
    if (!parcelaUnicaId) return;

    const bruto = formData.get("comprovante");
    const comprovante = bruto instanceof File && bruto.size > 0 ? bruto : null;

    if (!comprovante && !podeSemComprovante) {
      toast.error("Anexe o comprovante de pagamento.");
      return;
    }

    startTransition(async () => {
      /*
       * O comprovante sobe antes da ação: assim o único passo que resta é o
       * RPC, que aprova e paga junto ou não faz nada. Sem arquivo não há
       * upload, e o caminho vai nulo.
       */
      let caminho: string | null = null;

      if (comprovante) {
        const envio = await enviarArquivoParaStorage(
          "comprovantes-pagamento",
          `${obraId}/${compraId}`,
          comprovante
        );
        if (envio.path === null) {
          toast.error(envio.error);
          return;
        }
        caminho = envio.path;
      }

      try {
        const r = await pagarCompraAgoraAction(compraId, parcelaUnicaId, caminho);
        if (r?.error) {
          // Sem permissão o comprovante já subiu: desfaz, senão fica órfão no
          // bucket — invisível e ocupando espaço pago.
          if (caminho) await removerArquivosDoStorage("comprovantes-pagamento", [caminho]);
          toast.error(r.error);
          return;
        }
        toast.success("Ordem de compra aprovada e paga.");
        setPagarOpen(false);
      } catch (err) {
        if (caminho) await removerArquivosDoStorage("comprovantes-pagamento", [caminho]);
        toast.error(err instanceof Error ? err.message : "Erro ao pagar.");
      }
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={handleAprovar} disabled={pending}>
        Aprovar
      </Button>

      <Dialog open={recusarOpen} onOpenChange={setRecusarOpen}>
        <DialogTrigger render={<Button variant="destructive">Recusar</Button>} />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Recusar ordem de compra</DialogTitle>
          </DialogHeader>
          <form action={handleRecusar} className="flex flex-col gap-3">
            <Textarea name="motivo" placeholder="Motivo da recusa (opcional)" rows={3} />
            <DialogFooter>
              <Button type="submit" variant="destructive" disabled={pending}>
                Confirmar recusa
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {parcelaUnicaId && (
        <Dialog open={pagarOpen} onOpenChange={setPagarOpen}>
          <DialogTrigger render={<Button variant="outline">Pagar agora</Button>} />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Pagar ordem de compra agora</DialogTitle>
            </DialogHeader>
            <form action={handlePagarAgora} className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                {podeSemComprovante
                  ? "A ordem será aprovada e marcada como paga. Você pode anexar o comprovante ou seguir sem ele."
                  : "Anexe o comprovante de pagamento. A ordem de compra será aprovada e marcada como paga."}
              </p>
              {/* `required` só quando o anexo é exigido: com a dispensa, o
                  navegador barraria o envio antes de a ação ser chamada. */}
              <input
                type="file"
                name="comprovante"
                accept="image/*,application/pdf"
                required={!podeSemComprovante}
                className="text-sm"
              />
              <DialogFooter>
                <Button type="submit" disabled={pending}>
                  {pending ? "Enviando..." : "Confirmar pagamento"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
