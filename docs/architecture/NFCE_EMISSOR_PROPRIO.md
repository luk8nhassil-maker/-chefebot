# NFC-e própria no ChefeBot

## Operação

- Em **Configurações → Nota Fiscal**, abra os dados do emitente. O formulário compartilhado com o contador continua sendo a fonte do CNPJ, da IE, do regime e do endereço. As anotações do contador são informativas. Cadastre no painel a regra estruturada de cada item a emitir.
- A instalação precisa de `NFCE_CHAVE_PROTECAO` com 32 bytes aleatórios em hexadecimal e do `AUTH_SECRET` seguro já usado no login da equipe, com pelo menos 32 caracteres. Provisione a chave fiscal uma vez no gerenciador de segredos e preserve-a no backup. Alterar a chave sem migrar os dados torna os certificados já armazenados ilegíveis. O A1, a senha, o CSC, a série, a numeração e as regras fiscais são cadastrados e alterados pelo painel, sem publicar uma nova versão.
- Configure as séries e a numeração inicial por ambiente com o contador. Para o QR Code v2, informe o CSC e o identificador do ambiente. O QR Code v3 não depende de CSC. O painel mostra somente se o segredo foi cadastrado.
- A simulação usa pedido, classificação fiscal e certificado fictícios. Ela assina um XML e produz um DANFE claramente marcado, mas não cria protocolo fiscal. Homologação e produção usam o certificado do emitente e os serviços da SVRS. O desenvolvimento local e o Preview Vercel ficam impedidos de transmitir.
- A primeira nota autorizada em homologação vincula a prova à configuração atual. Produção exige credenciamento declarado, dados compatíveis, prova de homologação e a confirmação explícita do administrador. Alterar o questionário ou salvar a configuração invalida essa liberação. O administrador pode desativá-la no painel.

## Escopo da primeira versão

Um emitente do Maranhão, CRT 1, CNPJ numérico, venda interna ao consumidor e pedidos com snapshot oficial. ICMS CSOSN 102, 103, 300 ou 400, PIS e COFINS não tributados (CST 04–09). Regras fora deste grupo exigem ampliar o leiaute e validar com a contabilidade. A revisão fiscal deve verificar possíveis obrigações de IBS/CBS e informação aproximada de tributos antes da entrada em produção. Para entrega, o painel exige CPF e endereço conferidos. Para retirada, exige confirmação de venda presencial. Nenhum código fiscal real é sugerido. Nenhuma rota de pedidos, caixa ou pagamentos é alterada pela emissão.

O registro no Redis usa um namespace fiscal e não expira. A reserva do número, assinatura persistida e vínculo pedido/ambiente são mantidos com operações condicionais em Redis. Após falha de comunicação, a nota passa para consulta. O reenvio exige ausência para a mesma chave e reutiliza o XML assinado. Rejeições ficam registradas para revisão fiscal. Cancelamento, inutilização, contingência offline e correção de uma rejeição já transmitida não fazem parte desta versão. Para operação contínua, manter cópias dos XMLs, protocolos e sequência fiscal com a rotina de backup da instalação.

## Verificação

- Rodar os testes fiscais e de pedidos, pagamentos e financeiro com Vitest.
- No painel local, usar Redis isolado e credenciais fictícias. Confirmar gravação e reabertura, indicadores de pendência, restrição de administrador, simulação assinada, XML baixável, DANFE, rejeição, consulta e reenvio idempotente.
- Antes de autorizar produção, validar com o emitente e a contabilidade os dados reais, o A1 ICP-Brasil, a série disponível, o perfil dos itens e eventuais regras estaduais do QR Code. Conferir com a SEFAZ a primeira autorização em homologação, o protocolo e a consulta pelo QR Code. Depois, validar uma venda real com autorização do responsável.

## Referências oficiais

- [MOC NF-e/NFC-e e notas técnicas](https://moc.sped.fazenda.pr.gov.br/)
- [Serviços NFC-e da SVRS](https://dfe-portal.svrs.rs.gov.br/NFCE/Servicos)
- [Manual do DANFE NFC-e e QR Code](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/DanfeQrCodeNFCe.html)
- [Ajuste SINIEF 19/16](https://www.confaz.fazenda.gov.br/legislacao/ajustes/2016/AJ_019_16)
