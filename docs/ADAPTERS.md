# 本地毛线适配入口

默认解析标准 glTF 2.0 的 LINES（mode 1）、LINE_LOOP（mode 2）、LINE_STRIP（mode 3）。普通 mesh 表面和线都是显式标准数据，不生成私有资产。

高级接入中，维护者可以在本机应用源码注册某个已知格式的纯函数：

    parseGLB(bytes, {
      hairAdapters: {
        localLineExample: ({ meta, document }) => [{
          node: meta.targetNode,
          primitive: {
            mode: 1,
            attributes: { POSITION: meta.positionAccessor },
            indices: meta.indexAccessor
          }
        }]
      }
    });

示例元数据为 extras.fiberbenchHair = { adapter: "localLineExample", targetNode: 0, positionAccessor: 4, indexAccessor: 5 }。这些整数分别指本文件内的标准节点和 accessor，不接受文件路径、URL 或脚本。上面是接口说明，不是某个厂商格式的适配器，也不是默认安装的模块。回调结果依然走常规解析和范围校验。

先用完全合成或有明确共享许可的文件做夹具验证。不要把公司 GLB、真实图像、私钥、内部路径、运行时 token 或生产引擎材质写入仓库。扩展只接受能审查、不会网络访问的本机模块；不要从模型元数据加载脚本。

