export type GunOptions =
  | Partial<{
      /** Undocumented but mentioned. Write data to a JSON. */
      file: string;

      /** Undocumented but mentioned. Create a websocket server */
      web: any;

      /** Undocumented but mentioned. Amazon S3 */
      s3: {
        key: string;
        secret: string;
        bucket: string;
        region?: string;
        fakes3?: any;
      };

      /**
       * Azure Blob Storage, after `require('gun/lib/azure')` and `npm install @azure/storage-blob`.
       * Everything can also come from the environment, see `lib/azure.js`.
       */
      azure:
        | false
        | {
            connectionString?: string;
            accountName?: string;
            accountKey?: string;
            accountUrl?: string;
            credential?: any;
            containerName?: string;
            prefix?: string;
            /** A ready `ContainerClient`, instead of the account options. */
            containerClient?: any;
            /** `false`: do not try to create the container. */
            create?: boolean;
          };

      /** URLs, or an object with the URLs as properties and an empty object for each value. */
      peers: string[] | Record<string, {}>;

      /** default: true, creates and persists local (nodejs) data using Radisk. */
      radisk: boolean;

      /** default: true, persists local (browser) data to localStorage. */
      localStorage: boolean;

      /** How many milliseconds to wait for an answer or an acknowledgement. Default: 9000. */
      lack: number;

      /** A storage adapter for Radisk: `{put(file, data, cb), get(file, cb), list(cb)}`. */
      store: any;

      /** uuid allows you to override the default 24 random alphanumeric soul generator with your own function. */
      uuid(): string;

      /**
       * allows you to pass options to a 3rd party module. Their project README will likely list the exposed options
       * @see https://github.com/OisinHick/gun/wiki/Modules
       */
      [key: string]: any;
    }>
  | string
  | string[];
