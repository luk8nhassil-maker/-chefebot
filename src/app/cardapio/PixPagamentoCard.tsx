"use client";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, ChevronDown, Clock, Copy } from "lucide-react";
import { IconeCartao, IconeDinheiro } from "./PagamentoIcones";
import Image from "next/image";
import "./pixVisualAprovado.css";
import { copiarTexto } from "@/lib/clipboard";

// Card premium do pagamento Pix (tela "Pedido recebido!" do /cardapio).
// Reorganização visual apenas — todos os dados vêm de fora (props) e a
// origem/lógica de geração do Pix, auto-verificação e conciliação
// continuam intocadas em PublicCardapio (page.tsx). Este componente não
// busca dados, não chama APIs e não introduz nenhum estado persistido.
//
// Formato de bilhete (referência do Lucas): seções empilhadas — topo,
// meio e canhoto do QR. O recorte lateral e as bolinhas da base são
// máscara de verdade na forma de cada seção (pixVisualAprovado.css),
// nunca círculo colado por cima do card.
// "pago_total": misto com Pix E dinheiro já pagos (bilhete total pago).
export type PixPagamentoCardStatus = "aguardando_pix" | "pago" | "pago_total" | "em_revisao" | "conferencia_manual" | "nao_pix";

export type FormaPagamentoBilhete = "pix" | "dinheiro" | "cartao" | "misto";

export type PixPagamentoCardProps = {
  formaPagamento: FormaPagamentoBilhete;
  statusPix: PixPagamentoCardStatus;
  statusLabel: string;
  pedidoNumero: number;
  pedidoTotal: number;
  pixCodigoCopiaECola: string;
  temPixCopiaECola: boolean;
  isHibrido: boolean;
  hibridoAtual: { pix: number; dinheiro: number } | null;
  trocoConfirmadoTexto: string | null;
  money: (v: number) => string;
  onToast: (mensagem: string) => void;
};

// Ícone de pedido confirmado (Lucas): mesmo estilo brinquedo clay do
// carrinho/sacola e da referência do confete — cone roxo com faixas
// laranja, fitas azuis/amarelas, estrela amarela e bolinhas, tudo 3D
// macio com cantos arredondados (asset da referência, fundo
// transparente, leve). Explode uma vez ao abrir e depois acalma
// flutuando leve, nada duro. Aparece SEMPRE no pedido confirmado:
// dinheiro, cartão, misto com Pix pago e Pix pago. Pix puro e
// misto faltando a parte Pix NÃO comemoram: o Pix ainda está
// pendente, o pedido ainda não foi confirmado (Lucas, 2027-01-01).
function IconePedidoConfirmadoClay() {
  return (
    <span className="pix-confete pix-confirmado-icone" aria-hidden="true">
      <svg className="clay-fita fita-azul" viewBox="0 0 40 64" aria-hidden="true"><path d="M21 4 C9 16 33 24 21 36 C11 46 27 52 20 60" /></svg>
      <svg className="clay-fita fita-amarela" viewBox="0 0 64 32" aria-hidden="true"><path d="M4 18 C16 6 24 28 36 17 C46 8 52 20 60 13" /></svg>
      <svg className="clay-estrela" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 6 L29 17 L41 18 L32 26 L35 38 L24 31 L13 38 L16 26 L7 18 L19 17 Z" /></svg>
      <i className="clay-bolinha bolinha-laranja" /><i className="clay-bolinha bolinha-azul" />
      <i className="clay-bolinha bolinha-amarela" /><i className="clay-bolinha bolinha-rosa" />
      <Image className="confete-icone-3d" src="/cardapio/ilustracoes/pagamento/confete-clay.webp" width={360} height={452} alt="" unoptimized />
      <i className="confete-brilho" />
    </span>
  );
}

export default function PixPagamentoCard({
  formaPagamento,
  statusPix,
  statusLabel,
  pedidoNumero,
  pedidoTotal,
  pixCodigoCopiaECola,
  temPixCopiaECola,
  isHibrido,
  hibridoAtual,
  trocoConfirmadoTexto,
  money,
  onToast,
}: PixPagamentoCardProps) {
  const [copiado, setCopiado] = useState(false);
  // QR é alternativa (outro celular): nasce escondido pra o bilhete
  // ficar menor e o foco ser copiar. Toque abre/fecha.
  const [qrAberto, setQrAberto] = useState(false);
  const pagoTotal = statusPix === "pago_total";
  const pago = statusPix === "pago" || pagoTotal;
  // Canhoto do QR só existe com Pix pendente e código copia e cola.
  // Sem canhoto, o meio é a última seção e ganha as bolinhas da base.
  const temCanhoto = !pago && temPixCopiaECola && (formaPagamento === "pix" || formaPagamento === "misto");
  // Dinheiro e cartão ao receber confirmam na hora. Pix puro e misto
  // faltando a parte Pix NÃO confirmam antes do Pix cair: nem o
  // atendente nem o Mercado Pago confirmaram ainda (Lucas,
  // 2027-01-01) — chamar de "Pedido confirmado" ali estava errado.
  const confirmadoNaHora = formaPagamento === "dinheiro" || formaPagamento === "cartao";
  // Ícone clay de confirmado SEMPRE (Lucas): dinheiro, cartão e Pix
  // pago (puro ou parte do misto). Pix pendente, puro ou no misto,
  // nunca comemora.
  const pedidoConfirmado = pago || confirmadoNaHora;
  // Regra universal de status (Lucas): pendente = âmbar (atenção sem
  // assustar; vermelho pareceria erro). Vale pro Pix puro não pago e
  // pro misto faltando a parte Pix — dinheiro/cartão/pago intocados.
  const pendente = (formaPagamento === "pix" || formaPagamento === "misto") && !pago;
  // Cartão/dinheiro puros já pagos seguem o MESMO padrão dos
  // confirmados (Pix pago e misto total pago): "Pagamento
  // confirmado", valor pago e linha leve — nada falta. Misto com
  // só a parte Pix paga continua "Pedido confirmado!".
  const pagoPuro = pago && (formaPagamento === "cartao" || formaPagamento === "dinheiro");
  // REGRA UNIVERSAL do confirmado (Lucas): todo confirmado usa o
  // MESMO card verde do cartao confirmado, exatamente como esta —
  // veu verde suave no bilhete inteiro, titulo verde e icone de
  // dentro verde. Identifica num olhar, sem ler. Ambar e espera:
  // Pix puro nao pago e misto faltando o Pix ficam fora (ainda nao
  // confirmou). Vale pra Pix pago, dinheiro, cartao e misto com
  // Pix pago; o dinheiro que falta ao receber continua com o
  // pulso calmo dentro do card verde.
  const pagamentoConfirmado = pedidoConfirmado;
  // Misto faltando o Pix (Lucas, 2027-01-01): pendente coerente,
  // ambar no bilhete todo, sem confete e sem verde de confirmado
  // no topo — o pedido ainda nao foi confirmado. O Pix que falta
  // mantem logo oficial forte sem caixa, pulsando; dinheiro leve.
  const faltaPixMisto = formaPagamento === "misto" && !pago;
  const headline = faltaPixMisto
    ? "Só falta pagar a parte do Pix"
    : formaPagamento === "pix"
    ? pago ? "Pagamento confirmado" : statusPix === "em_revisao" || statusPix === "conferencia_manual" ? statusLabel : "Só falta pagar"
    : pagoTotal || pagoPuro ? "Pagamento confirmado" : "Pedido confirmado!";

  async function handleCopiar() {
    const ok = await copiarTexto(pixCodigoCopiaECola);
    onToast(ok ? "Pix copiado" : "Não consegui copiar. Toque em Copiar de novo.");
    if (ok) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    }
  }

  return (
    <div className={`pix-premium pilot-pix pix-bilhete pix-bilhete-${formaPagamento} ${pago || confirmadoNaHora ? "is-pago" : ""} ${pagamentoConfirmado ? "pagamento-confirmado" : ""} ${faltaPixMisto ? "pagamento-parcial" : ""}`}>
      <div className="pix-bilhete-secao pix-bilhete-topo">
        <div className={`pix-alerta ${pago || confirmadoNaHora ? "pago" : ""} ${pendente ? "pendente" : ""}`} role="status" aria-live="polite">
          {pedidoConfirmado ? (
            <IconePedidoConfirmadoClay />
          ) : formaPagamento === "dinheiro" ? (
            <span className="pix-forma-icone pix-forma-dinheiro" aria-hidden="true"><IconeDinheiro size={36} /></span>
          ) : formaPagamento === "cartao" ? (
            <span className="pix-forma-icone pix-forma-cartao" aria-hidden="true"><IconeCartao size={36} /></span>
          ) : formaPagamento === "misto" ? (
            // Misto faltando o Pix: sem confete de confirmado — logo
            // oficial do Pix no topo, igual ao Pix puro pendente.
            <Image className="pilot-pix-marca" src="/cardapio/ilustracoes/pagamento/pix-oficial.png" width={560} height={205} alt="Pix" unoptimized />
          ) : (
            <Image className="pilot-pix-marca" src="/cardapio/ilustracoes/pagamento/pix-oficial.png" width={560} height={205} alt="Pix" unoptimized />
          )}
          <p className="pix-alerta-headline">{pendente && <span className="pix-pendente-relogio" aria-hidden="true"><Clock size={20} strokeWidth={2.4} /></span>}{headline}</p>
          {formaPagamento === "pix" && pago && <Image className="pix-pago-marca" src="/cardapio/ilustracoes/pagamento/pix-oficial.png" width={560} height={205} alt="Pago via Pix" unoptimized />}
          {formaPagamento === "pix" ? !pago && (
            <p className="pix-alerta-sub">
              {statusPix === "aguardando_pix" ? (
                <>
                  {temPixCopiaECola ? "Copie e pague no app do banco. " : "O código Pix ainda não foi gerado. "}
                  <strong>Só depois vai pra cozinha.</strong>
                </>
              ) : (
                <strong>Só vai pra cozinha após a confirmação.</strong>
              )}
            </p>
          ) : (
            <p className="pix-alerta-sub">
              {formaPagamento === "dinheiro" && (pago ? <><strong>Pago em dinheiro.</strong></> : <>Pague em dinheiro ao receber. <strong>Já vai pra cozinha.</strong></>)}
              {formaPagamento === "cartao" && (pago ? <><strong>Pago no cartão.</strong></> : <>Pague no cartão ao receber. <strong>Já vai pra cozinha.</strong></>)}
              {formaPagamento === "misto" && (pagoTotal
                ? <><strong>Pix e dinheiro pagos.</strong></>
                : pago
                ? <>Parte do Pix paga. <strong>Dinheiro ao receber.</strong></>
                : <>Copie e pague no app do banco. <strong>O pedido só é confirmado depois que o Pix cair.</strong></>)}
            </p>
          )}
        </div>
        {/* Tracejado na linha dos recortes laterais, recuado como na referência. */}
        <div className="pix-bilhete-divisoria" aria-hidden="true" />
      </div>

      <div className={`pix-bilhete-secao pix-bilhete-meio ${temCanhoto ? "" : "pix-bilhete-ultima"}`}>
        {/* Dados do bilhete: pedido à esquerda, valor à direita — valor é
            o peso, é o que o cliente confere antes de pagar. */}
        <div className="pix-resumo-linha">
          <div className="pix-resumo-campo">
            <span className="pix-resumo-label">Pedido</span>
            <strong className="pix-resumo-pedido">#{pedidoNumero}</strong>
          </div>
          <div className="pix-resumo-campo pix-resumo-campo-valor">
            <span className="pix-resumo-label">{pagoTotal || pagoPuro || (formaPagamento === "pix" && pago) ? "Valor pago" : formaPagamento === "pix" ? "Valor a pagar" : "Total do pedido"}</span>
            <strong>{money(pedidoTotal)}</strong>
          </div>
        </div>

        {formaPagamento === "dinheiro" && (
          <div className="pix-hibrido-card">
            <p className={`pix-linha pix-linha-dinheiro ${pago ? "pix-linha-leve" : ""}`}><span className="pix-linha-icone" aria-hidden="true"><IconeDinheiro size={32} /></span><span><strong>Dinheiro:</strong> {money(pedidoTotal)}{pago ? <> — <span className="pix-pago-status">pago</span></> : <> <span className="pix-ao-receber">na hora de receber o pedido</span></>}</span></p>
            {trocoConfirmadoTexto && <p className={`pix-linha pix-linha-troco ${pago ? "pix-linha-leve" : ""}`}><span className="pix-linha-icone" aria-hidden="true"><IconeDinheiro size={24} /></span><span><strong>Troco:</strong> {trocoConfirmadoTexto}</span></p>}
          </div>
        )}
        {formaPagamento === "cartao" && (
          <div className="pix-hibrido-card">
            <p className={`pix-linha pix-linha-cartao ${pago ? "pix-linha-leve" : ""}`}><span className="pix-linha-icone" aria-hidden="true"><IconeCartao size={32} /></span><span><strong>Cartão:</strong> {money(pedidoTotal)}{pago ? <> — <span className="pix-pago-status">pago</span></> : <> na maquininha, <span className="pix-ao-receber">ao receber o pedido</span></>}</span></p>
          </div>
        )}
        {formaPagamento === "misto" && isHibrido && hibridoAtual && (
          <div className="pix-hibrido-card">
            {/* Peso só no que falta (Lucas): Pix não pago leva a logo
                oficial do Pix forte; dinheiro, que não falta agora,
                fica leve. Pix pago inverte: Pix leve, dinheiro volta
                ao peso normal (é o que falta ao receber). */}
            <p className={`pix-linha pix-linha-pix ${pago ? "pix-linha-leve" : "pix-linha-falta"}`}><span className="pix-linha-icone" aria-hidden="true"><Image className="pix-linha-logo" src="/cardapio/ilustracoes/pagamento/pix-oficial.png" width={560} height={205} alt="" unoptimized /></span><span><strong>Pix:</strong> {money(hibridoAtual.pix)} — <span className={`pix-pix-status ${pago ? "is-pago" : "is-pendente"}`}>{pago ? "pago" : "pague agora"}</span></span></p>
            {/* Pix pago, dinheiro ainda nao confirmado (Lucas): o
                dinheiro pulsa CALMO (falta-calma) — lembra que falta
                ao receber, sem a urgencia do Pix que falta agora.
                Total pago: leve e parado. Pix pendente: leve. */}
            <p className={`pix-linha pix-linha-dinheiro ${pago && !pagoTotal ? "pix-linha-falta-calma" : "pix-linha-leve"}`}><span className="pix-linha-icone" aria-hidden="true"><IconeDinheiro size={32} /></span><span><strong>Dinheiro:</strong> {money(hibridoAtual.dinheiro)}{pagoTotal ? <> — <span className="pix-pago-status">pago</span></> : pago ? <> <span className="pix-ao-receber">na hora de receber o pedido</span></> : " na hora de receber o pedido"}</span></p>
            {trocoConfirmadoTexto && <p className={`pix-linha pix-linha-troco ${pago && !pagoTotal ? "" : "pix-linha-leve"}`}><span className="pix-linha-icone" aria-hidden="true"><IconeDinheiro size={24} /></span><span><strong>Troco:</strong> {trocoConfirmadoTexto}</span></p>}
          </div>
        )}

        {!pago && temPixCopiaECola && (formaPagamento === "pix" || formaPagamento === "misto") && (
          <div className="pix-copia-cola-card">
            {/* Ação principal no celular: copiar. O código comprido fica
                escondido — só o botão aparece, sem assustar. QR é
                alternativa pra outro aparelho, no canhoto, depois e menor. */}
            <button
              type="button"
              className={`pix-copiar-btn ${copiado ? "copiado" : ""}`}
              onClick={handleCopiar}
              aria-label="Copiar código Pix copia e cola"
            >
              {copiado ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />}
              <span aria-live="polite">{copiado ? "Código copiado ✓" : "Copiar código Pix"}</span>
            </button>
            <p className="pix-pos-pagamento">A confirmação aparece aqui sozinha.</p>
          </div>
        )}

        {/* Sem código copia e cola não há chave manual: pagamento Pix é
            só copiar o código ou escanear o QR (decisão do Lucas). Sem
            código, o subtítulo avisa e nada de chave aparece. */}
      </div>

      {temCanhoto && (
        <div className="pix-bilhete-secao pix-bilhete-canhoto pix-bilhete-ultima">
          <div className={`pix-qr-card ${qrAberto ? "is-aberto" : ""}`}>
            <button
              type="button"
              className="pix-qr-toggle"
              onClick={() => setQrAberto((aberto) => !aberto)}
              aria-expanded={qrAberto}
              aria-controls="pix-qr-conteudo"
            >
              <span>{qrAberto ? "Esconder QR Code" : "Mostrar QR Code"}</span>
              <ChevronDown className="pix-qr-chevron" size={18} aria-hidden="true" />
            </button>
            {qrAberto && (
              <div className="pix-qr-conteudo" id="pix-qr-conteudo">
                <p className="pix-qr-titulo">Ou escaneie com outro celular</p>
                <div className="pix-qr-glow">
                  <QRCodeSVG className="pix-qr-svg" value={pixCodigoCopiaECola} size={220} level="M" aria-label="QR Code Pix" />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
