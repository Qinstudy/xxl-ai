package com.xxl.ai.api.sample.legacy;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.ClientHttpRequestFactory;
import org.springframework.http.client.ClientHttpRequestInterceptor;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.support.RestClientAdapter;
import org.springframework.web.service.invoker.HttpServiceProxyFactory;

import java.net.http.HttpClient;
import java.time.Duration;

/**
 * 老 ERP 声明式客户端装配：短超时保护 + 双模 24h 凭证拦截器
 *
 * @author xxl-ai 2026-11-29
 */
@Configuration
public class LegacyClientConfig {

    /** 构造限定连接与读取超时的请求工厂，防慢接口拖死整个 MCP 通道 */
    public static ClientHttpRequestFactory buildTimeoutFactory(Duration connectTimeout, Duration readTimeout) {
        HttpClient jdkClient = HttpClient.newBuilder().connectTimeout(connectTimeout).build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(jdkClient);
        factory.setReadTimeout(readTimeout);
        return factory;
    }

    /** 独立登录客户端（不挂业务拦截器，防止登录重入死循环） */
    @Bean("legacyLoginErpClient")
    public LegacyErpClient legacyLoginErpClient(@Value("${xxl-ai.legacy-erp.base-url:http://127.0.0.1:8091}") String erpBaseUrl) {
        RestClient loginRestClient = RestClient.builder()
                .baseUrl(erpBaseUrl)
                .requestFactory(buildTimeoutFactory(Duration.ofSeconds(3), Duration.ofSeconds(8)))
                .build();
        return HttpServiceProxyFactory.builderFor(RestClientAdapter.create(loginRestClient))
                .build().createClient(LegacyErpClient.class);
    }

    /** 模式 A 服务专用凭证管理器（懒登录，不阻塞应用启动） */
    @Bean
    public LegacySystemTokenManager legacySystemTokenManager(
            @Qualifier("legacyLoginErpClient") LegacyErpClient loginClient,
            @Value("${xxl-ai.legacy-erp.service-user:erp_reader}") String serviceUser,
            @Value("${xxl-ai.legacy-erp.service-password:ErpRead#2026}") String servicePassword) {
        return new LegacySystemTokenManager(() -> {
            LegacyErpClient.LegacyEnvelope<LegacyErpClient.LoginResp> envelope =
                    loginClient.login(new LegacyErpClient.LoginReq(serviceUser, servicePassword));
            if (envelope == null || envelope.code() != 0 || envelope.data() == null) {
                throw new IllegalStateException("老 ERP 登录失败: " + (envelope != null ? envelope.message() : "空响应"));
            }
            return envelope.data().token();
        });
    }

    /** 对外业务查询声明式客户端：绑定 3s/8s 短超时与双模凭证拦截器 */
    @Bean("legacyErpClient")
    public LegacyErpClient legacyErpClient(
            @Value("${xxl-ai.legacy-erp.base-url:http://127.0.0.1:8091}") String erpBaseUrl,
            LegacySystemTokenManager tokenManager) {
        return createErpClient(erpBaseUrl, tokenManager, Duration.ofSeconds(3), Duration.ofSeconds(8));
    }

    /** 便于单测复用的客户段装配入口（可按需传入自定义超时时间） */
    public static LegacyErpClient createErpClient(String baseUrl,
                                                  LegacySystemTokenManager tokenManager,
                                                  Duration connectTimeout,
                                                  Duration readTimeout) {
        ClientHttpRequestInterceptor tokenInterceptor = (request, body, execution) -> {
            String userToken = UserTokenContext.get();
            if (StringUtils.hasText(userToken)) {
                // 模式 B：原样透传员工个人 24h Token，过期直接提示重登，绝不降级回模式 A
                request.getHeaders().setBearerAuth(userToken);
                ClientHttpResponse response = execution.execute(request, body);
                if (response.getStatusCode().value() == 401) {
                    response.close();
                    throw new LegacyErpClient.LegacyUnauthorizedException("员工个人老系统登录凭证已过期");
                }
                return response;
            }
            // 模式 A：托管专用只读账号，遇 HTTP 401 时加锁刷新并重试 1 次
            String serviceToken = tokenManager.getValidToken();
            request.getHeaders().setBearerAuth(serviceToken);
            ClientHttpResponse response = execution.execute(request, body);
            if (response.getStatusCode().value() == 401) {
                response.close();
                String refreshed = tokenManager.refreshToken(serviceToken);
                request.getHeaders().setBearerAuth(refreshed);
                return execution.execute(request, body);
            }
            return response;
        };

        RestClient restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(buildTimeoutFactory(connectTimeout, readTimeout))
                .requestInterceptor(tokenInterceptor)
                .build();
        return HttpServiceProxyFactory.builderFor(RestClientAdapter.create(restClient))
                .build().createClient(LegacyErpClient.class);
    }

}
