/**
 * Padrões dos templates, em código.
 *
 * GERADO a partir de zapturnomaxweb/lib/services/email-templates.ts — não
 * redigitado. Para atualizar, rode novamente a extração.
 *
 * Isto NÃO é só semente de banco: é reserva em TEMPO DE RENDERIZAÇÃO. Se a
 * linha do template sumir ou alguém salvar um corpo vazio no painel, o envio
 * cai para este texto em vez de quebrar. Com semente apenas, um salvar vazio
 * derrubaria a recuperação de senha de um produto inteiro e a única saída
 * seria SQL.
 */

export interface TemplatePadrao {
  key: string;
  name: string;
  description: string;
  variables: string[];
  subject: string;
  body: string;
  toggleable: boolean;
  trigger: string;
  events: string[];
  sample: Record<string, string>;
}

export const TEMPLATES_PADRAO: Record<string, TemplatePadrao> = {
  "password_reset": {
    "key": "password_reset",
    "name": "Recuperação de senha",
    "description": "Enviado com o código de 6 dígitos quando o usuário escolhe recuperar a senha por e-mail.",
    "variables": [
      "{{Código}}"
    ],
    "subject": "Código de recuperação de senha: {{Código}}",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Recuperação de senha</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  Recebemos um pedido para redefinir a senha da sua conta <strong>ZapturbomaxWeb</strong>.\n  Use o código abaixo para continuar. Ele é válido por <strong>15 minutos</strong>.\n</p>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <span style=\"display:inline-block;background:#eefbf6;border:2px dashed #10b981;border-radius:12px;padding:16px 32px;font-size:30px;font-weight:bold;letter-spacing:10px;color:#0f7669;font-family:'Courier New',monospace;\">{{Código}}</span>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Se você não solicitou a recuperação de senha, ignore este e-mail — nada será alterado.\n  Nunca compartilhe este código com ninguém, nem mesmo com o suporte.\n</p>",
    "toggleable": false,
    "trigger": "Usuário pede para recuperar a senha por e-mail",
    "events": [],
    "sample": {
      "Código": "123456"
    }
  },
  "welcome": {
    "key": "welcome",
    "name": "Boas-vindas (novo acesso)",
    "description": "Enviado automaticamente quando um novo acesso é criado por uma compra (checkout Cakto/Kiwify), com login e senha padrão.",
    "variables": [
      "{{Nome}}",
      "{{Email}}",
      "{{Senha}}",
      "{{Url}}"
    ],
    "subject": "Bem-vindo à ZapturbomaxWeb! Seu acesso está pronto 🚀",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Bem-vindo, {{Nome}}! 🎉</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  Seu acesso à <strong>ZapturbomaxWeb</strong> foi criado com sucesso.\n  Guarde os dados abaixo para entrar na plataforma:\n</p>\n<div style=\"background:#eefbf6;border:1px solid #10b981;border-radius:12px;padding:18px 22px;margin:0 0 24px;\">\n  <p style=\"font-size:14px;color:#0e161a;margin:0 0 8px;\"><strong>Login:</strong> {{Email}}</p>\n  <p style=\"font-size:14px;color:#0e161a;margin:0;\"><strong>Senha:</strong> {{Senha}}</p>\n</div>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Acessar a plataforma</a>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Recomendamos trocar a senha no primeiro acesso. Precisa de ajuda? Fale com nosso suporte respondendo este e-mail.\n</p>",
    "toggleable": true,
    "trigger": "Compra aprovada, assinatura criada ou renovada — só para conta criada pelo checkout, ainda com a senha padrão (envio único por usuário)",
    "events": [
      "purchase_approved",
      "subscription_created",
      "subscription_renewed"
    ],
    "sample": {
      "Nome": "Usuário de Teste",
      "Email": "usuario@exemplo.com",
      "Senha": "senha-exemplo"
    }
  },
  "team_invite": {
    "key": "team_invite",
    "name": "Convite de equipe (CRM de Demandas)",
    "description": "Enviado quando alguém sem conta na plataforma é convidado pra trabalhar no CRM de Demandas de outra pessoa.",
    "variables": [
      "{{Nome}}",
      "{{Dono}}",
      "{{Url}}"
    ],
    "subject": "{{Dono}} te convidou pro CRM de Demandas 📋",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Você foi convidado(a)! 📋</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  <strong>{{Dono}}</strong> te convidou pra trabalhar junto no CRM de Demandas da\n  <strong>ZapturbomaxWeb</strong>. Clique no botão abaixo pra criar sua senha e começar\n  a usar — o link expira em 7 dias.\n</p>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Criar minha senha e entrar</a>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Esse acesso é restrito ao CRM de Demandas dessa equipe. Se você não esperava esse convite, pode ignorar este e-mail.\n</p>",
    "toggleable": false,
    "trigger": "Pessoa sem conta é convidada para o CRM de Demandas",
    "events": [],
    "sample": {
      "Nome": "Usuário Convidado",
      "Dono": "Fulano de Tal"
    }
  },
  "team_added": {
    "key": "team_added",
    "name": "Adicionado à equipe (CRM de Demandas)",
    "description": "Enviado quando uma conta que já existe na plataforma é adicionada ao CRM de Demandas de outra pessoa.",
    "variables": [
      "{{Nome}}",
      "{{Dono}}",
      "{{Url}}"
    ],
    "subject": "{{Dono}} te adicionou ao CRM de Demandas 📋",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Você faz parte de uma equipe agora! 📋</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  <strong>{{Dono}}</strong> te adicionou como membro do CRM de Demandas dele(a) na\n  <strong>ZapturbomaxWeb</strong>. Entre com sua conta de sempre pra ver o board.\n</p>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Abrir o CRM de Demandas</a>\n</div>",
    "toggleable": false,
    "trigger": "Conta existente é adicionada ao CRM de Demandas",
    "events": [],
    "sample": {
      "Nome": "Usuário de Teste",
      "Dono": "Fulano de Tal"
    }
  },
  "renewal": {
    "key": "renewal",
    "name": "Renovação de assinatura",
    "description": "Enviado quando a assinatura do usuário é renovada na Cakto (subscription_renewed). Não dispara na primeira compra — nesse caso sai o boas-vindas.",
    "variables": [
      "{{Nome}}",
      "{{Email}}",
      "{{Plano}}",
      "{{Validade}}",
      "{{Url}}"
    ],
    "subject": "Assinatura renovada com sucesso ✅",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Assinatura renovada, {{Nome}}! ✅</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  Recebemos o pagamento e sua assinatura da <strong>ZapturbomaxWeb</strong> foi renovada.\n  Está tudo certo para você continuar usando a plataforma sem interrupções.\n</p>\n<div style=\"background:#eefbf6;border:1px solid #10b981;border-radius:12px;padding:18px 22px;margin:0 0 24px;\">\n  <p style=\"font-size:14px;color:#0e161a;margin:0 0 8px;\"><strong>Plano:</strong> {{Plano}}</p>\n  <p style=\"font-size:14px;color:#0e161a;margin:0;\"><strong>Válida até:</strong> {{Validade}}</p>\n</div>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Acessar a plataforma</a>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Alguma dúvida sobre a cobrança ou o plano? Fale com nosso suporte respondendo este e-mail.\n</p>",
    "toggleable": true,
    "trigger": "Assinatura renovada (quando o boas-vindas não saiu no mesmo evento)",
    "events": [
      "subscription_renewed"
    ],
    "sample": {
      "Nome": "Usuário de Teste",
      "Email": "usuario@exemplo.com",
      "Plano": "Plano Pro",
      "Validade": "12/08/2026"
    }
  },
  "free_plan_upgrade": {
    "key": "free_plan_upgrade",
    "name": "Incentivo ao plano pago (lead free)",
    "description": "Enviado uma vez para quem está no plano gratuito há 7 dias ou mais, incentivando a assinar um plano pago.",
    "variables": [
      "{{Nome}}",
      "{{Email}}",
      "{{Url}}"
    ],
    "subject": "Que tal liberar todo o potencial da ZapturbomaxWeb, {{Nome}}?",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Ainda no plano gratuito, {{Nome}}?</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  Notamos que você está usando a <strong>ZapturbomaxWeb</strong> no plano gratuito.\n  Com um plano pago você libera mais instâncias, mais disparos por dia e recursos\n  avançados de automação — tudo para vender mais no WhatsApp.\n</p>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Conhecer os planos</a>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Dúvidas sobre qual plano combina com você? Responda este e-mail e nosso time te ajuda.\n</p>",
    "toggleable": true,
    "trigger": "Cron /api/cron/free-plan-lead-email: plano gratuito há 7 dias ou mais (envio único)",
    "events": [],
    "sample": {
      "Nome": "Usuário de Teste",
      "Email": "usuario@exemplo.com"
    }
  },
  "payment_overdue": {
    "key": "payment_overdue",
    "name": "Assinatura atrasada",
    "description": "Enviado quando a cobrança recorrente da assinatura falha (subscription_renewal_refused) e o status vira \"past_due\".",
    "variables": [
      "{{Nome}}",
      "{{Email}}",
      "{{Plano}}",
      "{{Url}}"
    ],
    "subject": "Não conseguimos confirmar o pagamento da sua assinatura ⚠️",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Sua assinatura está com pagamento pendente</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  Olá, {{Nome}}. Tentamos cobrar a renovação da sua assinatura do <strong>{{Plano}}</strong>\n  na <strong>ZapturbomaxWeb</strong>, mas o pagamento não foi aprovado.\n  Para evitar a interrupção do seu acesso, regularize o quanto antes.\n</p>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Regularizar pagamento</a>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Se você já regularizou, pode ignorar este e-mail. Dúvidas? Responda esta mensagem que nosso suporte te ajuda.\n</p>",
    "toggleable": true,
    "trigger": "Renovação recusada — a assinatura passa para past_due",
    "events": [
      "subscription_renewal_refused"
    ],
    "sample": {
      "Nome": "Usuário de Teste",
      "Email": "usuario@exemplo.com",
      "Plano": "Plano Pro"
    }
  },
  "refund_winback": {
    "key": "refund_winback",
    "name": "Reembolso — reengajamento com desconto",
    "description": "Enviado quando um reembolso é processado (refund), com uma oferta para o cliente voltar a assinar. Edite o texto abaixo para incluir o percentual/cupom da campanha atual.",
    "variables": [
      "{{Nome}}",
      "{{Email}}",
      "{{Url}}"
    ],
    "subject": "Sentimos sua falta, {{Nome}} — que tal voltar com uma condição especial?",
    "body": "\n<h1 style=\"font-size:20px;color:#0e161a;margin:0 0 12px;\">Seu reembolso foi processado</h1>\n<p style=\"font-size:14px;color:#5c6b70;margin:0 0 24px;line-height:1.6;\">\n  Olá, {{Nome}}. Confirmamos o reembolso da sua assinatura na <strong>ZapturbomaxWeb</strong>.\n  Se foi algo que poderíamos ter feito diferente, queremos te dar uma segunda chance:\n  preparamos uma <strong>condição especial de desconto</strong> para você voltar a assinar.\n</p>\n<div style=\"text-align:center;margin:0 0 24px;\">\n  <a href=\"{{Url}}\" style=\"display:inline-block;background:#10b981;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 36px;border-radius:10px;\">Aproveitar a oferta</a>\n</div>\n<p style=\"font-size:12px;color:#5c6b70;margin:0;line-height:1.6;\">\n  Se preferir, responda este e-mail e conte pra gente o que podemos melhorar.\n</p>",
    "toggleable": true,
    "trigger": "Reembolso processado",
    "events": [
      "refund"
    ],
    "sample": {
      "Nome": "Usuário de Teste",
      "Email": "usuario@exemplo.com"
    }
  }
};
