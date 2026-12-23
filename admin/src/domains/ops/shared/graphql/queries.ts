import { gql } from "@apollo/client";

export const CURRENT_OPERATOR_QUERY = gql`
  query CurrentOperator {
    currentOperator {
      userId
      role
      capabilities
    }
  }
`;

export const OPERATOR_EXTENSIONS_QUERY = gql`
  query OperatorExtensions {
    operatorExtensions {
      key
      service
      module
      displayName
      description
      version
      sdkVersionRange
      locales
      remote {
        name
        manifestUrl
        contentHash
      }
      slots {
        id
        slot
        label
        module
        order
      }
    }
  }
`;
